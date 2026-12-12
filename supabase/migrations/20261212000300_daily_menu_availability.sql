begin;

alter table public.product_variants add column if not exists sold_out_on date;

-- A menu item marked out of stock returns automatically on the next Vietnam business day.
create or replace function public._create_order_core(
  p_channel public.order_channel,p_fulfillment public.fulfillment_type,p_items jsonb,
  p_idempotency_key text,p_payment_method public.payment_method,
  p_guest_name text,p_guest_phone text,p_guest_email text,p_guest_address jsonb,
  p_note text,p_table_session_id uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid(); v_actor_key text; v_key_hash text; v_request_hash bytea;
  v_key public.idempotency_keys; v_order public.orders; v_line jsonb; v_variant_id uuid;
  v_combo_id uuid; v_product_id uuid; v_product_name text; v_variant_name text;
  v_unit_price bigint; v_options uuid[]; v_options_price bigint; v_options_snapshot jsonb;
  v_group record; v_selected_count integer; v_qty integer; v_line_snapshot jsonb; v_rate_count integer;
  v_subtotal bigint := 0; v_lines jsonb := '[]'::jsonb; v_preparation_kind text; v_preparation_label text; v_item_note text;
begin
  if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)<1 or jsonb_array_length(p_items)>30 then raise exception 'items must contain between 1 and 30 lines' using errcode='22023'; end if;
  if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9_-]{32,128}$' then raise exception 'idempotency key must be a high-entropy token' using errcode='22023'; end if;
  if p_payment_method not in ('cash','bank_transfer') then raise exception 'unsupported payment method' using errcode='22023'; end if;
  if p_channel='pos' and (v_actor is null or not public.is_store_owner()) then raise exception 'not authorized' using errcode='42501'; end if;
  if p_channel='online' and (length(coalesce(p_guest_name,''))>120 or length(coalesce(p_guest_phone,''))>32 or length(coalesce(p_guest_email,''))>254) then raise exception 'guest fields exceed allowed length' using errcode='22023'; end if;
  if length(coalesce(p_note,''))>500 then raise exception 'note exceeds allowed length' using errcode='22023'; end if;
  if p_channel='online' and nullif(trim(p_guest_phone),'') is not null and length(regexp_replace(p_guest_phone,'[^0-9]','','g')) not between 8 and 15 then raise exception 'guest phone must contain 8 to 15 digits' using errcode='22023'; end if;
  if p_channel='online' and nullif(trim(p_guest_email),'') is not null and trim(p_guest_email) !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'guest email is invalid' using errcode='22023'; end if;
  if p_channel='online' and (p_fulfillment not in ('pickup','dine_in') or p_table_session_id is not null) then raise exception 'online orders support pickup or dine-in' using errcode='22023'; end if;
  if p_channel='pos' and (p_fulfillment not in ('pickup','dine_in') or (p_fulfillment='dine_in')<>(p_table_session_id is not null)) then raise exception 'POS supports pickup or an open dine-in table session' using errcode='22023'; end if;

  v_key_hash := encode(extensions.digest(convert_to(p_idempotency_key,'UTF8'),'sha256'),'hex');
  if p_channel='online' then
    if nullif(regexp_replace(p_guest_phone,'[^0-9]','','g'),'') is not null or nullif(trim(p_guest_email),'') is not null then
      v_actor_key := 'guest:'||encode(extensions.digest(convert_to(coalesce(nullif(regexp_replace(p_guest_phone,'[^0-9]','','g'),''),lower(nullif(trim(p_guest_email),''))), 'UTF8'),'sha256'),'hex');
    else v_actor_key := 'guest:anonymous:'||v_key_hash; end if;
  else
    v_actor_key := 'owner:'||v_actor::text;
    if p_table_session_id is not null and not exists(select 1 from public.table_sessions where id=p_table_session_id and status='open') then raise exception 'table session is not open' using errcode='22023'; end if;
  end if;
  v_request_hash := extensions.digest(convert_to(jsonb_build_object('channel',p_channel,'fulfillment',p_fulfillment,'items',p_items,'method',p_payment_method,'guest_name',p_guest_name,'guest_phone',p_guest_phone,'guest_email',p_guest_email,'guest_address',p_guest_address,'note',p_note,'table_session_id',p_table_session_id)::text,'UTF8'),'sha256');
  select * into v_key from public.idempotency_keys where scope=p_channel::text and actor_key=v_actor_key and idempotency_key=v_key_hash for update;
  if found then
    if v_key.request_hash<>v_request_hash then raise exception 'idempotency key was already used for a different request' using errcode='22023'; end if;
    if v_key.result_order_id is null then raise exception 'order request is still being processed' using errcode='55P03'; end if;
    select * into v_order from public.orders where id=v_key.result_order_id;
    return jsonb_build_object('order_id',v_order.id,'order_number',v_order.order_number,'status',v_order.status,'total_vnd',v_order.total_vnd,'tracking_token',case when p_channel='online' then p_idempotency_key else null end,'replayed',true);
  end if;
  if p_channel='online' then
    if not exists(select 1 from public.store_settings s where s.id=1 and s.is_accepting_orders and ((s.business_hours_start<=s.business_hours_end and (now() at time zone s.timezone)::time between s.business_hours_start and s.business_hours_end) or (s.business_hours_start>s.business_hours_end and ((now() at time zone s.timezone)::time>=s.business_hours_start or (now() at time zone s.timezone)::time<=s.business_hours_end)))) then raise exception 'online ordering is closed or outside configured business hours' using errcode='55000'; end if;
    if not exists(select 1 from public.store_settings s where s.id=1 and nullif(trim(s.store_name),'') is not null and nullif(trim(s.phone),'') is not null)
      or not exists(select 1 from public.products p where p.is_active and ((not p.is_combo and exists(select 1 from public.product_variants v where v.product_id=p.id and v.is_active and (v.is_available or v.sold_out_on < (now() at time zone 'Asia/Ho_Chi_Minh')::date) and v.price_vnd>0)) or (p.is_combo and exists(select 1 from public.combos c where c.product_id=p.id and c.is_active and c.price_vnd>0)))) then
      raise exception 'store contact or confirmed sellable menu is not configured' using errcode='55000';
    end if;
    if nullif(regexp_replace(p_guest_phone,'[^0-9]','','g'),'') is not null or nullif(trim(p_guest_email),'') is not null then
      insert into public.guest_order_rate_limits(contact_hash,hour_bucket,order_count) values(substr(v_actor_key,7),date_trunc('hour',now()),1)
      on conflict(contact_hash) do update set order_count=case when guest_order_rate_limits.hour_bucket<date_trunc('hour',now()) then 1 else guest_order_rate_limits.order_count+1 end,hour_bucket=date_trunc('hour',now()),updated_at=now() returning order_count into v_rate_count;
      if v_rate_count>10 then return jsonb_build_object('error_code','rate_limited','message','Too many new orders for this contact in one hour'); end if;
    end if;
  end if;
  insert into public.idempotency_keys(scope,actor_key,idempotency_key,request_hash) values(p_channel::text,v_actor_key,v_key_hash,v_request_hash) on conflict(scope,actor_key,idempotency_key) do nothing;
  select * into v_key from public.idempotency_keys where scope=p_channel::text and actor_key=v_actor_key and idempotency_key=v_key_hash for update;
  if v_key.request_hash<>v_request_hash then raise exception 'idempotency key was already used for a different request' using errcode='22023'; end if;
  if v_key.result_order_id is not null then select * into v_order from public.orders where id=v_key.result_order_id; return jsonb_build_object('order_id',v_order.id,'order_number',v_order.order_number,'status',v_order.status,'total_vnd',v_order.total_vnd,'tracking_token',case when p_channel='online' then p_idempotency_key else null end,'replayed',true); end if;

  for v_line in select value from jsonb_array_elements(p_items) loop
    v_options_snapshot:='[]'::jsonb; v_options:=array[]::uuid[]; v_variant_id:=nullif(v_line->>'variant_id','')::uuid; v_combo_id:=nullif(v_line->>'combo_product_id','')::uuid;
    if num_nonnulls(v_variant_id,v_combo_id)<>1 then raise exception 'each line must identify one active variant or combo' using errcode='22023'; end if;
    if jsonb_typeof(v_line->'quantity') is distinct from 'number' or (v_line->>'quantity') !~ '^[0-9]+$' then raise exception 'quantity must be an integer' using errcode='22023'; end if;
    v_qty:=(v_line->>'quantity')::integer; if v_qty<1 or v_qty>20 then raise exception 'quantity must be between 1 and 20' using errcode='22023'; end if;
    v_preparation_kind:=coalesce(nullif(trim(v_line->>'preparation_kind'),''),'default');
    v_preparation_label:=coalesce(nullif(trim(v_line->>'preparation_label'),''),'Mặc định');
    v_item_note:=nullif(trim(v_line->>'item_note'),'');
    if length(v_preparation_label)>60 or length(coalesce(v_item_note,''))>250
      or v_preparation_kind not in ('sugar','spice','default')
      or (v_preparation_kind='sugar' and v_preparation_label not in ('Không đường','Ít đường','Có đường'))
      or (v_preparation_kind='spice' and v_preparation_label not in ('Cấp 1','Cấp 2','Cấp 3','Cấp 4','Cấp 5','Cấp 6','Cấp 7'))
      or (v_preparation_kind='default' and v_preparation_label<>'Mặc định') then
      raise exception 'invalid preparation choice or item note' using errcode='22023';
    end if;
    if v_line ? 'option_ids' and jsonb_typeof(v_line->'option_ids')<>'array' then raise exception 'option_ids must be an array' using errcode='22023'; end if;
    v_options:=coalesce(array(select value::uuid from jsonb_array_elements_text(coalesce(v_line->'option_ids','[]'::jsonb))),array[]::uuid[]);
    if cardinality(v_options)<>(select count(distinct x) from unnest(v_options) x) then raise exception 'duplicate option selection' using errcode='22023'; end if;
    if v_variant_id is not null then
      select p.id,p.name,v.name,v.price_vnd into v_product_id,v_product_name,v_variant_name,v_unit_price from public.product_variants v join public.products p on p.id=v.product_id where v.id=v_variant_id and v.is_active and (v.is_available or v.sold_out_on < (now() at time zone 'Asia/Ho_Chi_Minh')::date) and p.is_active and not p.is_combo;
      if not found then raise exception 'product variant is unavailable or sold out' using errcode='22023'; end if;
      for v_group in select g.id,g.min_selections,g.max_selections from public.product_option_groups pg join public.option_groups g on g.id=pg.option_group_id where pg.product_id=v_product_id and g.is_active loop
        select count(*) into v_selected_count from public.options o where o.option_group_id=v_group.id and o.is_active and o.id=any(v_options);
        if v_selected_count<v_group.min_selections or v_selected_count>v_group.max_selections then raise exception 'option selection count is invalid' using errcode='22023'; end if;
      end loop;
      if exists(select 1 from unnest(v_options) s(id) left join public.options o on o.id=s.id and o.is_active left join public.option_groups g on g.id=o.option_group_id and g.is_active left join public.product_option_groups pg on pg.product_id=v_product_id and pg.option_group_id=o.option_group_id where o.id is null or g.id is null or pg.product_id is null) then raise exception 'option is not active for this product' using errcode='22023'; end if;
      select coalesce(sum(o.price_delta_vnd),0),coalesce(jsonb_agg(jsonb_build_object('id',o.id,'name',o.name,'price_delta_vnd',o.price_delta_vnd) order by o.sort_order),'[]'::jsonb) into v_options_price,v_options_snapshot from public.options o where o.id=any(v_options);
      v_unit_price:=v_unit_price+v_options_price; v_line_snapshot:=jsonb_build_object('product_name',v_product_name,'variant_name',v_variant_name,'options',v_options_snapshot);
    else
      if cardinality(v_options)>0 then raise exception 'options on combo lines are not supported' using errcode='22023'; end if;
      select p.id,p.name,c.price_vnd into v_product_id,v_product_name,v_unit_price from public.combos c join public.products p on p.id=c.product_id where c.product_id=v_combo_id and c.is_active and p.is_active and p.is_combo;
      if not found or exists(select 1 from public.combo_items where combo_product_id=v_combo_id and is_selectable) then raise exception 'combo is inactive or requires unconfigured selections' using errcode='22023'; end if;
      v_variant_name:=null; v_line_snapshot:=jsonb_build_object('product_name',v_product_name,'combo_components',coalesce((select jsonb_agg(jsonb_build_object('variant_id',ci.component_variant_id,'variant_name',pv.name,'quantity',ci.quantity) order by ci.sort_order) from public.combo_items ci join public.product_variants pv on pv.id=ci.component_variant_id where ci.combo_product_id=v_combo_id),'[]'::jsonb));
    end if;
    v_line_snapshot:=v_line_snapshot||jsonb_build_object('preparation_kind',v_preparation_kind,'preparation_label',v_preparation_label,'item_note',v_item_note);
    v_subtotal:=v_subtotal+v_unit_price*v_qty; v_lines:=v_lines||jsonb_build_array(jsonb_build_object('variant_id',v_variant_id,'combo_id',v_combo_id,'quantity',v_qty,'unit_price_vnd',v_unit_price,'snapshot',v_line_snapshot,'options',v_options_snapshot));
  end loop;
  if v_subtotal<=0 then raise exception 'order total must be positive' using errcode='22023'; end if;
  insert into public.orders(channel,fulfillment,status,guest_name,guest_phone,guest_email,guest_address,public_token_hash,subtotal_vnd,discount_vnd,tax_vnd,total_vnd,note,table_session_id,created_by)
  values(p_channel,p_fulfillment,'placed',nullif(trim(p_guest_name),''),nullif(trim(p_guest_phone),''),nullif(trim(p_guest_email),''),p_guest_address,case when p_channel='online' then extensions.digest(convert_to(p_idempotency_key,'UTF8'),'sha256') else null end,v_subtotal,0,0,v_subtotal,nullif(trim(p_note),''),p_table_session_id,v_actor) returning * into v_order;
  for v_line in select value from jsonb_array_elements(v_lines) loop insert into public.order_items(order_id,product_variant_id,combo_product_id,item_snapshot,quantity,unit_price_vnd,selected_options) values(v_order.id,nullif(v_line->>'variant_id','')::uuid,nullif(v_line->>'combo_id','')::uuid,v_line->'snapshot',(v_line->>'quantity')::integer,(v_line->>'unit_price_vnd')::bigint,coalesce(v_line->'options','[]'::jsonb)); end loop;
  insert into public.payments(order_id,method,status,amount_vnd,captured_at) values(v_order.id,p_payment_method,'pending',v_order.total_vnd,null);
  insert into public.order_status_events(order_id,from_status,to_status,actor_id,note) values(v_order.id,null,'placed',v_actor,'Order created by trusted RPC');
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(v_actor,'order.create','order',v_order.id::text,jsonb_build_object('channel',p_channel,'fulfillment',p_fulfillment,'total_vnd',v_order.total_vnd));
  -- Ingredient recipes and ledger are optional for this small shop; sellability is managed from the menu.
  update public.idempotency_keys set result_order_id=v_order.id where id=v_key.id;
  return jsonb_build_object('order_id',v_order.id,'order_number',v_order.order_number,'status',v_order.status,'total_vnd',v_order.total_vnd,'tracking_token',case when p_channel='online' then p_idempotency_key else null end,'replayed',false);
end;
$$;
revoke all on function public._create_order_core(public.order_channel,public.fulfillment_type,jsonb,text,public.payment_method,text,text,text,jsonb,text,uuid) from public,anon,authenticated;

-- Keep the existing order state machine but do not make order acceptance depend on ingredient recipes or ledger stock.
create or replace function public.transition_order(p_order_id uuid,p_to public.order_status,p_note text default null)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare v_order public.orders; v_from public.order_status;
begin
  if not public.is_store_owner() then raise exception 'not authorized' using errcode='42501'; end if;
  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'order not found' using errcode='P0002'; end if;
  v_from := v_order.status;
  if not ((v_from='draft' and p_to in ('placed','cancelled'))
    or (v_from='placed' and p_to in ('accepted','cancelled'))
    or (v_from='accepted' and p_to in ('preparing','cancelled'))
    or (v_from='preparing' and p_to in ('ready','cancelled'))
    or (v_from='ready' and p_to='completed')) then
    raise exception 'invalid order transition' using errcode='22023';
  end if;
  if p_to='cancelled' then perform public._release_order_reservation(p_order_id,coalesce(p_note,'Order cancelled')); end if;
  update public.orders set status=p_to,
    placed_at=case when p_to='placed' then now() else placed_at end,
    completed_at=case when p_to='completed' then now() else completed_at end,
    cancelled_at=case when p_to='cancelled' then now() else cancelled_at end
  where id=p_order_id returning * into v_order;
  insert into public.order_status_events(order_id,from_status,to_status,actor_id,note)
    values(p_order_id,v_from,p_to,auth.uid(),p_note);
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,details)
    values(auth.uid(),'order.transition','order',p_order_id::text,jsonb_build_object('from',v_from,'to',p_to,'note',p_note));
  return v_order;
end;
$$;
revoke all on function public.transition_order(uuid,public.order_status,text) from public;
grant execute on function public.transition_order(uuid,public.order_status,text) to authenticated;
notify pgrst, 'reload schema';
commit;

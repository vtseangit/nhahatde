begin;
alter table public.dining_tables add column if not exists qr_token_hash bytea;
alter table public.dining_tables add column if not exists qr_token_created_at timestamptz;
alter table public.dining_tables add column if not exists qr_token_revoked_at timestamptz;
do $$ declare c record; begin for c in select conname from pg_catalog.pg_constraint where conrelid='public.orders'::regclass and contype='c' and pg_catalog.pg_get_constraintdef(oid) ilike '%guest_phone%' and pg_catalog.pg_get_constraintdef(oid) ilike '%guest_email%' and pg_catalog.pg_get_constraintdef(oid) ilike '%customer_id%' loop execute format('alter table public.orders drop constraint %I',c.conname); end loop; end $$;create or replace function public._create_order_core(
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
  v_subtotal bigint := 0; v_lines jsonb := '[]'::jsonb; v_output jsonb;
begin
  if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)<1 or jsonb_array_length(p_items)>30 then
    raise exception 'items must contain between 1 and 30 lines' using errcode='22023';
  end if;
  if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9_-]{32,128}$' then
    raise exception 'idempotency key must be a high-entropy token' using errcode='22023';
  end if;
  if p_payment_method not in ('cash','bank_transfer') then raise exception 'unsupported payment method' using errcode='22023'; end if;
  if p_channel='pos' and not public.is_store_owner() then raise exception 'not authorized' using errcode='42501'; end if;
if p_channel='online' and (length(coalesce(p_guest_name,''))>120 or length(coalesce(p_guest_phone,''))>32 or length(coalesce(p_guest_email,''))>254) then
    raise exception 'guest fields exceed allowed length' using errcode='22023';
  end if;
  if length(coalesce(p_note,''))>500 then raise exception 'note exceeds allowed length' using errcode='22023'; end if;
  if p_channel='online' and nullif(trim(p_guest_phone),'') is not null
    and length(regexp_replace(p_guest_phone,'[^0-9]','','g')) not between 8 and 15 then
    raise exception 'guest phone must contain 8 to 15 digits' using errcode='22023';
  end if;
  if p_channel='online' and nullif(trim(p_guest_email),'') is not null
    and trim(p_guest_email) !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'guest email is invalid' using errcode='22023';
  end if;
  if p_channel='online' and (p_fulfillment not in ('pickup','dine_in') or p_table_session_id is not null) then
    raise exception 'online orders support pickup or dine-in' using errcode='22023';
  end if;
  if p_channel='pos' and (p_fulfillment not in ('pickup','dine_in') or (p_fulfillment='dine_in')<>(p_table_session_id is not null)) then
    raise exception 'POS supports pickup or an open dine-in table session' using errcode='22023';
  end if;
  if p_channel='pos' and (v_actor is null or not public.is_store_owner()) then raise exception 'not authorized' using errcode='42501'; end if;

  v_key_hash := encode(extensions.digest(convert_to(p_idempotency_key,'UTF8'),'sha256'),'hex');
  if p_channel='online' then
    if nullif(regexp_replace(p_guest_phone,'[^0-9]','','g'),'') is not null or nullif(trim(p_guest_email),'') is not null then
      v_actor_key := 'guest:'||encode(extensions.digest(convert_to(coalesce(nullif(regexp_replace(p_guest_phone,'[^0-9]','','g'),''),lower(nullif(trim(p_guest_email),''))), 'UTF8'),'sha256'),'hex');
    else
      v_actor_key := 'guest:anonymous:'||v_key_hash;
    end if;
  else
    v_actor_key := 'owner:'||v_actor::text;
    if p_table_session_id is not null and not exists(select 1 from public.table_sessions where id=p_table_session_id and status='open') then
      raise exception 'table session is not open' using errcode='22023';
    end if;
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
    if not exists(select 1 from public.store_settings s where s.id=1 and s.is_accepting_orders
      and ((s.business_hours_start<=s.business_hours_end and (now() at time zone s.timezone)::time between s.business_hours_start and s.business_hours_end)
        or (s.business_hours_start>s.business_hours_end and ((now() at time zone s.timezone)::time>=s.business_hours_start or (now() at time zone s.timezone)::time<=s.business_hours_end)))) then
      raise exception 'online ordering is closed or outside configured business hours' using errcode='55000';
    end if;
    if nullif(regexp_replace(p_guest_phone,'[^0-9]','','g'),'') is not null or nullif(trim(p_guest_email),'') is not null then
      insert into public.guest_order_rate_limits(contact_hash,hour_bucket,order_count) values(substr(v_actor_key,7),date_trunc('hour',now()),1)
      on conflict(contact_hash) do update set order_count=case when guest_order_rate_limits.hour_bucket<date_trunc('hour',now()) then 1 else guest_order_rate_limits.order_count+1 end,hour_bucket=date_trunc('hour',now()),updated_at=now()
      returning order_count into v_rate_count;
      if v_rate_count>10 then return jsonb_build_object('error_code','rate_limited','message','Too many new orders for this contact in one hour'); end if;
    end if;
  end if;

  insert into public.idempotency_keys(scope,actor_key,idempotency_key,request_hash)
    values(p_channel::text,v_actor_key,v_key_hash,v_request_hash)
    on conflict(scope,actor_key,idempotency_key) do nothing;
  select * into v_key from public.idempotency_keys where scope=p_channel::text and actor_key=v_actor_key and idempotency_key=v_key_hash for update;
  if v_key.request_hash<>v_request_hash then raise exception 'idempotency key was already used for a different request' using errcode='22023'; end if;
  if v_key.result_order_id is not null then
    select * into v_order from public.orders where id=v_key.result_order_id;
    return jsonb_build_object('order_id',v_order.id,'order_number',v_order.order_number,'status',v_order.status,'total_vnd',v_order.total_vnd,'tracking_token',case when p_channel='online' then p_idempotency_key else null end,'replayed',true);
  end if;

  for v_line in select value from jsonb_array_elements(p_items) loop
    v_options_snapshot := '[]'::jsonb;
    v_options := array[]::uuid[];
    v_variant_id := nullif(v_line->>'variant_id','')::uuid;
    v_combo_id := nullif(v_line->>'combo_product_id','')::uuid;
    if num_nonnulls(v_variant_id,v_combo_id)<>1 then raise exception 'each line must identify one active variant or combo' using errcode='22023'; end if;
    if jsonb_typeof(v_line->'quantity') is distinct from 'number' or (v_line->>'quantity') !~ '^[0-9]+$' then raise exception 'quantity must be an integer' using errcode='22023'; end if;
    v_qty := (v_line->>'quantity')::integer;
    if v_qty<1 or v_qty>20 then raise exception 'quantity must be between 1 and 20' using errcode='22023'; end if;
    if v_line ? 'option_ids' and jsonb_typeof(v_line->'option_ids')<>'array' then raise exception 'option_ids must be an array' using errcode='22023'; end if;
    v_options := coalesce(array(select value::uuid from jsonb_array_elements_text(coalesce(v_line->'option_ids','[]'::jsonb))),array[]::uuid[]);
    if cardinality(v_options)<>(select count(distinct x) from unnest(v_options) x) then raise exception 'duplicate option selection' using errcode='22023'; end if;

    if v_variant_id is not null then
      select p.id,p.name,v.name,v.price_vnd into v_product_id,v_product_name,v_variant_name,v_unit_price
      from public.product_variants v join public.products p on p.id=v.product_id
      where v.id=v_variant_id and v.is_active and p.is_active and not p.is_combo;
      if not found then raise exception 'product variant is unavailable' using errcode='22023'; end if;
      for v_group in select g.id,g.min_selections,g.max_selections from public.product_option_groups pg join public.option_groups g on g.id=pg.option_group_id where pg.product_id=v_product_id and g.is_active loop
        select count(*) into v_selected_count from public.options o where o.option_group_id=v_group.id and o.is_active and o.id=any(v_options);
        if v_selected_count<v_group.min_selections or v_selected_count>v_group.max_selections then raise exception 'option selection count is invalid' using errcode='22023'; end if;
      end loop;
      if exists(select 1 from unnest(v_options) s(id) left join public.options o on o.id=s.id and o.is_active left join public.option_groups g on g.id=o.option_group_id and g.is_active left join public.product_option_groups pg on pg.product_id=v_product_id and pg.option_group_id=o.option_group_id where o.id is null or g.id is null or pg.product_id is null) then
        raise exception 'option is not active for this product' using errcode='22023';
      end if;
      select coalesce(sum(o.price_delta_vnd),0),coalesce(jsonb_agg(jsonb_build_object('id',o.id,'name',o.name,'price_delta_vnd',o.price_delta_vnd) order by o.sort_order),'[]'::jsonb)
        into v_options_price,v_options_snapshot from public.options o where o.id=any(v_options);
      v_unit_price := v_unit_price + v_options_price;
      v_line_snapshot := jsonb_build_object('product_name',v_product_name,'variant_name',v_variant_name,'options',v_options_snapshot);
    else
      if cardinality(v_options)>0 then raise exception 'options on combo lines are not supported' using errcode='22023'; end if;
      select p.id,p.name,c.price_vnd into v_product_id,v_product_name,v_unit_price
      from public.combos c join public.products p on p.id=c.product_id
      where c.product_id=v_combo_id and c.is_active and p.is_active and p.is_combo;
      if not found or exists(select 1 from public.combo_items where combo_product_id=v_combo_id and is_selectable) then
        raise exception 'combo is inactive or requires unconfigured selections' using errcode='22023';
      end if;
      v_variant_name := null;
      v_line_snapshot := jsonb_build_object('product_name',v_product_name,'combo_components',coalesce((select jsonb_agg(jsonb_build_object('variant_id',ci.component_variant_id,'variant_name',pv.name,'quantity',ci.quantity) order by ci.sort_order) from public.combo_items ci join public.product_variants pv on pv.id=ci.component_variant_id where ci.combo_product_id=v_combo_id),'[]'::jsonb));
    end if;
    v_subtotal := v_subtotal + v_unit_price*v_qty;
    v_lines := v_lines||jsonb_build_array(jsonb_build_object('variant_id',v_variant_id,'combo_id',v_combo_id,'quantity',v_qty,'unit_price_vnd',v_unit_price,'snapshot',v_line_snapshot,'options',v_options_snapshot));
  end loop;

  if v_subtotal<=0 then raise exception 'order total must be positive' using errcode='22023'; end if;
  insert into public.orders(channel,fulfillment,status,guest_name,guest_phone,guest_email,guest_address,public_token_hash,subtotal_vnd,discount_vnd,tax_vnd,total_vnd,note,table_session_id,created_by)
  values(p_channel,p_fulfillment,'placed',nullif(trim(p_guest_name),''),nullif(trim(p_guest_phone),''),nullif(trim(p_guest_email),''),p_guest_address,
    case when p_channel='online' then extensions.digest(convert_to(p_idempotency_key,'UTF8'),'sha256') else null end,
    v_subtotal,0,0,v_subtotal,nullif(trim(p_note),''),p_table_session_id,v_actor)
  returning * into v_order;

  for v_line in select value from jsonb_array_elements(v_lines) loop
    insert into public.order_items(order_id,product_variant_id,combo_product_id,item_snapshot,quantity,unit_price_vnd,selected_options)
    values(v_order.id,nullif(v_line->>'variant_id','')::uuid,nullif(v_line->>'combo_id','')::uuid,v_line->'snapshot',(v_line->>'quantity')::integer,(v_line->>'unit_price_vnd')::bigint,coalesce(v_line->'options','[]'::jsonb));
  end loop;
  insert into public.payments(order_id,method,status,amount_vnd,captured_at)
  values(v_order.id,p_payment_method,case when p_channel='pos' and p_payment_method='cash' then 'captured'::public.payment_status else 'pending'::public.payment_status end,v_order.total_vnd,
    case when p_channel='pos' and p_payment_method='cash' then now() else null end);
  insert into public.order_status_events(order_id,from_status,to_status,actor_id,note) values(v_order.id,null,'placed',v_actor,'Order created by trusted RPC');
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(v_actor,'order.create','order',v_order.id::text,jsonb_build_object('channel',p_channel,'fulfillment',p_fulfillment,'total_vnd',v_order.total_vnd));
  perform public._reserve_order_inventory(v_order.id);
  update public.idempotency_keys set result_order_id=v_order.id where id=v_key.id;
  return jsonb_build_object('order_id',v_order.id,'order_number',v_order.order_number,'status',v_order.status,'total_vnd',v_order.total_vnd,'tracking_token',case when p_channel='online' then p_idempotency_key else null end,'replayed',false);
end;
$$;
drop function public.place_online_order(jsonb,public.fulfillment_type,text,text,text,public.payment_method,text,text,uuid,uuid);
create function public.place_online_order(p_items jsonb,p_fulfillment public.fulfillment_type,p_guest_name text,p_guest_phone text,p_guest_email text,p_payment_method public.payment_method,p_idempotency_key text,p_note text default null,p_bank_settings_version uuid default null,p_table_qr_token text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_bank public.bank_transfer_settings; v_bank_found boolean:=false; v_result jsonb; v_snapshot jsonb; v_order_id uuid; v_session_id uuid; v_table_id uuid; v_table_name text; v_replayed boolean;
begin
 if p_fulfillment not in ('pickup','dine_in') or (p_fulfillment='pickup' and p_table_qr_token is not null) or (p_fulfillment='dine_in' and (p_table_qr_token is null or p_table_qr_token !~ '^[a-f0-9]{64}$')) then raise exception 'a valid table QR token is required for dine-in orders' using errcode='22023'; end if;
 if p_payment_method='bank_transfer' then select * into v_bank from public.bank_transfer_settings where id=1 for share; v_bank_found:=found; end if;
 if p_fulfillment='dine_in' then select t.id,t.name into v_table_id,v_table_name from public.dining_tables t where t.is_active and t.qr_token_hash=extensions.digest(convert_to(p_table_qr_token,'UTF8'),'sha256') for update; if not found then raise exception 'table QR is invalid or revoked' using errcode='22023'; end if; if exists(select 1 from public.table_session_tables st join public.table_sessions s on s.id=st.session_id where st.table_id=v_table_id and st.unlinked_at is null and s.status='closing') then raise exception 'table session is closing' using errcode='55000'; end if; end if;
 v_result:=public._create_order_core('online',p_fulfillment,p_items,p_idempotency_key,p_payment_method,p_guest_name,p_guest_phone,p_guest_email,null,p_note,null);
 if v_result ? 'error_code' then return v_result; end if; v_order_id:=(v_result->>'order_id')::uuid; v_replayed:=coalesce((v_result->>'replayed')::boolean,false);
 if v_replayed and p_fulfillment='dine_in' and not exists(select 1 from public.orders o join public.table_session_tables st on st.session_id=o.table_session_id where o.id=v_order_id and st.table_id=v_table_id and st.unlinked_at is null) then raise exception 'idempotency key was already used for a different table' using errcode='22023'; end if;
 if not v_replayed and p_payment_method='bank_transfer' then if not v_bank_found or not v_bank.is_enabled or p_bank_settings_version is distinct from v_bank.config_version then raise exception 'bank transfer is disabled or settings changed; reload checkout' using errcode='22023'; end if; v_snapshot:=jsonb_build_object('bank_name',v_bank.bank_name,'bank_bin',v_bank.bank_bin,'account_number',v_bank.account_number,'account_holder',v_bank.account_holder,'qr_path',v_bank.qr_path,'config_version',v_bank.config_version); update public.payments set bank_transfer_snapshot=v_snapshot where order_id=v_order_id and method='bank_transfer'; elsif p_payment_method='bank_transfer' then select bank_transfer_snapshot into v_snapshot from public.payments where order_id=v_order_id and method='bank_transfer'; end if;
 if not v_replayed and p_fulfillment='dine_in' then select s.id into v_session_id from public.table_session_tables st join public.table_sessions s on s.id=st.session_id where st.table_id=v_table_id and st.unlinked_at is null and s.status='open' order by s.opened_at desc limit 1 for update of s; if v_session_id is null then insert into public.table_sessions(status,opened_by,note) values('open',null,'Guest QR dine-in session') returning id into v_session_id; insert into public.table_session_tables(session_id,table_id) values(v_session_id,v_table_id); insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(null,'guest.table_session.open','table_session',v_session_id::text,jsonb_build_object('table_id',v_table_id)); end if; update public.orders set table_session_id=v_session_id where id=v_order_id; insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(null,'guest.order.table_link','order',v_order_id::text,jsonb_build_object('table_id',v_table_id,'table_name',v_table_name)); end if;
 return v_result||jsonb_build_object('fulfillment',p_fulfillment,'table_name',v_table_name,'bank_transfer_snapshot',v_snapshot);
end $$;
revoke all on function public.place_online_order(jsonb,public.fulfillment_type,text,text,text,public.payment_method,text,text,uuid,text) from public;
grant execute on function public.place_online_order(jsonb,public.fulfillment_type,text,text,text,public.payment_method,text,text,uuid,text) to anon,authenticated;
create or replace view public.storefront_tables as select t.id,t.name from public.dining_tables t where t.is_active and not exists(select 1 from public.table_session_tables st join public.table_sessions s on s.id=st.session_id where st.table_id=t.id and st.unlinked_at is null and s.status in ('open','closing'));
revoke all on public.storefront_tables from anon,authenticated;
create function public.resolve_table_qr(p_table_qr_token text) returns jsonb language plpgsql stable security definer set search_path='' as $$ declare v_name text; begin if p_table_qr_token is null or p_table_qr_token !~ '^[a-f0-9]{64}$' then return jsonb_build_object('valid',false); end if; select t.name into v_name from public.dining_tables t where t.is_active and t.qr_token_hash=extensions.digest(convert_to(p_table_qr_token,'UTF8'),'sha256'); if not found then return jsonb_build_object('valid',false); end if; return jsonb_build_object('valid',true,'table_name',v_name); end $$;
revoke all on function public.resolve_table_qr(text) from public; grant execute on function public.resolve_table_qr(text) to anon,authenticated;
create function public.rotate_table_qr(p_table_id uuid) returns text language plpgsql security definer set search_path='' as $$ declare v_token text; v_name text; begin if not public.is_store_owner() then raise exception 'owner required' using errcode='42501'; end if; v_token:=encode(extensions.gen_random_bytes(32),'hex'); update public.dining_tables set qr_token_hash=extensions.digest(convert_to(v_token,'UTF8'),'sha256'),qr_token_created_at=now(),qr_token_revoked_at=null where id=p_table_id and is_active returning name into v_name; if not found then raise exception 'active table not found' using errcode='22023'; end if; insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'table.qr.rotate','dining_table',p_table_id::text,jsonb_build_object('table_name',v_name)); return v_token; end $$;
revoke all on function public.rotate_table_qr(uuid) from public,anon; grant execute on function public.rotate_table_qr(uuid) to authenticated;
create function public.revoke_table_qr(p_table_id uuid) returns void language plpgsql security definer set search_path='' as $$ declare v_name text; begin if not public.is_store_owner() then raise exception 'owner required' using errcode='42501'; end if; update public.dining_tables set qr_token_hash=null,qr_token_revoked_at=now() where id=p_table_id returning name into v_name; if not found then raise exception 'table not found' using errcode='22023'; end if; insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'table.qr.revoke','dining_table',p_table_id::text,jsonb_build_object('table_name',v_name)); end $$;
revoke all on function public.revoke_table_qr(uuid) from public,anon; grant execute on function public.revoke_table_qr(uuid) to authenticated;
commit;
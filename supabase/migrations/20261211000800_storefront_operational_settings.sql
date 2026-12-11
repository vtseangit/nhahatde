begin;

alter table public.ingredients
  add column if not exists low_stock_threshold_base numeric(18,6);
alter table public.ingredients
  drop constraint if exists ingredients_low_stock_threshold_base_check;
alter table public.ingredients
  add constraint ingredients_low_stock_threshold_base_check
  check (low_stock_threshold_base is null or low_stock_threshold_base > 0);

alter table public.bank_transfer_settings
  add column if not exists is_enabled boolean not null default false;
alter table public.combos alter column price_vnd drop not null;
alter table public.payments
  add column if not exists bank_transfer_snapshot jsonb;

-- Guest dine-in may exist without a table assignment; when one is selected,
-- the online RPC creates a real, locked table session in the same transaction.
do $$
declare c record;
begin
  for c in
    select conname from pg_catalog.pg_constraint
    where conrelid='public.orders'::regclass and contype='c'
      and pg_catalog.pg_get_constraintdef(oid) ilike '%table_session_id is not null%'
  loop
    execute format('alter table public.orders drop constraint %I',c.conname);
  end loop;
end $$;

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
  if p_channel='online' and (nullif(trim(p_guest_phone),'') is null and nullif(trim(p_guest_email),'') is null) then
    raise exception 'guest phone or email is required' using errcode='22023';
  end if;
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

  if p_channel='online' then
    v_actor_key := 'guest:'||encode(extensions.digest(convert_to(coalesce(
      nullif(regexp_replace(p_guest_phone,'[^0-9]','','g'),''),
      lower(nullif(trim(p_guest_email),''))), 'UTF8'),'sha256'),'hex');
  else
    v_actor_key := 'owner:'||v_actor::text;
    if p_table_session_id is not null and not exists(select 1 from public.table_sessions where id=p_table_session_id and status='open') then
      raise exception 'table session is not open' using errcode='22023';
    end if;
  end if;

  v_key_hash := encode(extensions.digest(convert_to(p_idempotency_key,'UTF8'),'sha256'),'hex');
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
    insert into public.guest_order_rate_limits(contact_hash,hour_bucket,order_count)
    values(substr(v_actor_key,7),date_trunc('hour',now()),1)
    on conflict(contact_hash) do update set
      order_count=case when guest_order_rate_limits.hour_bucket<date_trunc('hour',now()) then 1 else guest_order_rate_limits.order_count+1 end,
      hour_bucket=date_trunc('hour',now()),updated_at=now()
    returning order_count into v_rate_count;
    if v_rate_count>10 then return jsonb_build_object('error_code','rate_limited','message','Too many new orders for this contact in one hour'); end if;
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

create or replace view public.storefront_settings as
  select store_name, nullif(trim(address),'') as address
  from public.store_settings where id=1;
grant select on public.storefront_settings to anon, authenticated;

create or replace view public.storefront_bank_transfer as
  select bank_name,bank_bin,account_number,account_holder,qr_path,config_version
  from public.bank_transfer_settings where id=1 and is_enabled;
grant select on public.storefront_bank_transfer to anon, authenticated;

create or replace view public.storefront_tables as
  select t.id,t.name
  from public.dining_tables t
  where t.is_active and not exists (
    select 1 from public.table_session_tables st
    join public.table_sessions s on s.id=st.session_id
    where st.table_id=t.id and st.unlinked_at is null
      and s.status in ('open','closing')
  );
grant select on public.storefront_tables to anon, authenticated;

create or replace function public.set_bank_transfer_enabled(p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_store_owner() then
    raise exception 'owner required' using errcode='42501';
  end if;
  if p_enabled and not exists(select 1 from public.bank_transfer_settings where id=1) then
    raise exception 'bank account and validated QR must be configured first' using errcode='22023';
  end if;
  update public.bank_transfer_settings
  set is_enabled=p_enabled, config_version=gen_random_uuid(),
      updated_by=auth.uid(), updated_at=now()
  where id=1;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,details)
  values(auth.uid(),'bank_transfer.settings.toggle','bank_transfer_settings','1',
    jsonb_build_object('is_enabled',p_enabled));
end $$;
revoke all on function public.set_bank_transfer_enabled(boolean) from public,anon;
grant execute on function public.set_bank_transfer_enabled(boolean) to authenticated;

create or replace function public.save_bank_transfer_settings(
  p_bank_name text,p_bank_bin text,p_account_number text,p_account_holder text,
  p_qr_path text,p_qr_payload text
) returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.is_store_owner() then raise exception 'owner required' using errcode='42501'; end if;
  if length(trim(p_bank_name)) not between 2 and 100
     or p_bank_bin !~ '^[0-9]{6}$'
     or p_account_number !~ '^[0-9]{1,32}$'
     or length(trim(p_account_holder)) not between 2 and 100
     or p_qr_path !~ '^payment/[a-f0-9-]{36}[.](png|jpg|webp)$'
     or length(p_qr_payload) not between 50 and 4096 then
    raise exception 'invalid bank settings' using errcode='22023';
  end if;
  insert into public.bank_transfer_settings(
    id,bank_name,bank_bin,account_number,account_holder,qr_path,qr_payload,
    config_version,updated_by,updated_at,is_enabled
  ) values(1,trim(p_bank_name),p_bank_bin,p_account_number,
    upper(trim(p_account_holder)),p_qr_path,p_qr_payload,gen_random_uuid(),
    auth.uid(),now(),false)
  on conflict(id) do update set
    bank_name=excluded.bank_name,bank_bin=excluded.bank_bin,
    account_number=excluded.account_number,account_holder=excluded.account_holder,
    qr_path=excluded.qr_path,qr_payload=excluded.qr_payload,
    config_version=gen_random_uuid(),updated_by=excluded.updated_by,
    updated_at=excluded.updated_at,is_enabled=false;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,details)
  values(auth.uid(),'bank_transfer.settings.update','bank_transfer_settings','1',
    jsonb_build_object('bank_bin',p_bank_bin,'account_number_last4',right(p_account_number,4),'qr_payload_crc',right(p_qr_payload,4)));
end $$;
revoke all on function public.save_bank_transfer_settings(text,text,text,text,text,text) from public,anon;
grant execute on function public.save_bank_transfer_settings(text,text,text,text,text,text) to authenticated;

create or replace function public.create_combo_draft(
  p_name text,p_slug text,p_category_id uuid,p_price_vnd bigint
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_product_id uuid;
begin
  if not public.is_store_owner() then raise exception 'owner required' using errcode='42501'; end if;
  if length(trim(p_name)) not between 1 and 120 or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
     or (p_price_vnd is not null and p_price_vnd<0) then
    raise exception 'combo needs a name, slug and owner-entered positive price' using errcode='22023';
  end if;
  insert into public.products(category_id,name,slug,is_active,is_combo)
  values(p_category_id,trim(p_name),p_slug,false,true) returning id into v_product_id;
  insert into public.combos(product_id,price_vnd,is_active)
  values(v_product_id,p_price_vnd,false);
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,details)
  values(auth.uid(),'combo.create','product',v_product_id::text,jsonb_build_object('price_vnd',p_price_vnd));
  return v_product_id;
end $$;
revoke all on function public.create_combo_draft(text,text,uuid,bigint) from public,anon;
grant execute on function public.create_combo_draft(text,text,uuid,bigint) to authenticated;

create or replace function public.save_combo_configuration(
  p_product_id uuid,p_price_vnd bigint,p_items jsonb,p_is_active boolean
) returns void language plpgsql security definer set search_path='' as $$
declare v_count integer;
begin
  if not public.is_store_owner() then raise exception 'owner required' using errcode='42501'; end if;
  if (p_price_vnd is not null and p_price_vnd<0) or p_items is null
     or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)>30 then
    raise exception 'invalid combo configuration' using errcode='22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) x(item)
    where coalesce(item->>'variant_id','') !~* '^[0-9a-f-]{36}$'
       or coalesce(item->>'quantity','') !~ '^[0-9]+$'
       or (item->>'quantity')::integer not between 1 and 20
  ) or exists (
    select (item->>'variant_id')::uuid from jsonb_array_elements(p_items) x(item)
    group by (item->>'variant_id')::uuid having count(*)>1
  ) then raise exception 'combo components must be unique active variants with quantities 1 to 20' using errcode='22023'; end if;
  if not exists(select 1 from public.combos where product_id=p_product_id for update) then
    raise exception 'combo not found' using errcode='P0002';
  end if;
  select count(*) into v_count from jsonb_array_elements(p_items);
  if p_is_active and (p_price_vnd is null or p_price_vnd<=0 or v_count=0) then
    raise exception 'publishing requires a confirmed positive price and at least one component' using errcode='22023';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_items) x(item)
    left join public.product_variants v on v.id=(item->>'variant_id')::uuid
    left join public.products p on p.id=v.product_id
    where v.id is null or not v.is_active or not p.is_active or p.is_combo
  ) then raise exception 'each component must be an active non-combo variant' using errcode='23514'; end if;
  if p_is_active and exists (
    select 1 from jsonb_array_elements(p_items) x(item)
    where not exists (
      select 1 from public.recipes r join public.recipe_items ri on ri.recipe_id=r.id
      where r.product_variant_id=(item->>'variant_id')::uuid and r.is_active
        and r.effective_from<=now() and (r.effective_to is null or r.effective_to>now())
    )
  ) then raise exception 'publishing requires a configured component recipe' using errcode='23514'; end if;
  delete from public.combo_items where combo_product_id=p_product_id;
  insert into public.combo_items(combo_product_id,component_variant_id,quantity,is_selectable,sort_order)
  select p_product_id,(item->>'variant_id')::uuid,(item->>'quantity')::integer,false,ordinality::integer
  from jsonb_array_elements(p_items) with ordinality x(item,ordinality);
  update public.combos set price_vnd=p_price_vnd,is_active=p_is_active where product_id=p_product_id;
  update public.products set is_active=p_is_active where id=p_product_id;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,details)
  values(auth.uid(),'combo.settings.update','product',p_product_id::text,
    jsonb_build_object('price_vnd',p_price_vnd,'is_active',p_is_active,'component_count',v_count));
end $$;
revoke all on function public.save_combo_configuration(uuid,bigint,jsonb,boolean) from public,anon;
grant execute on function public.save_combo_configuration(uuid,bigint,jsonb,boolean) to authenticated;

create or replace function public._order_inventory_requirements(p_order_id uuid)
returns table (ingredient_id uuid, quantity_base numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (
    select 1
    from public.order_items oi
    where oi.order_id=p_order_id and (
      (oi.product_variant_id is not null and not exists (
        select 1 from public.recipes r join public.recipe_items ri on ri.recipe_id=r.id
        where r.product_variant_id=oi.product_variant_id and r.is_active
          and r.effective_from<=now() and (r.effective_to is null or r.effective_to>now())
      ))
      or (oi.combo_product_id is not null and (
        not exists(select 1 from public.combo_items ci where ci.combo_product_id=oi.combo_product_id)
        or exists(select 1 from public.combo_items ci where ci.combo_product_id=oi.combo_product_id and ci.is_selectable)
      ))
    )
  ) then raise exception 'active recipes and fixed combo components are required' using errcode='23514'; end if;

  if exists (
    with targets as (
      select oi.product_variant_id as variant_id
      from public.order_items oi where oi.order_id=p_order_id and oi.product_variant_id is not null
      union
      select ci.component_variant_id
      from public.order_items oi join public.combo_items ci on ci.combo_product_id=oi.combo_product_id
      where oi.order_id=p_order_id and oi.combo_product_id is not null
    )
    select 1 from targets t
    left join public.product_variants v on v.id=t.variant_id and v.is_active
    left join public.products p on p.id=v.product_id and p.is_active and not p.is_combo
    left join lateral (
      select r.id from public.recipes r
      where r.product_variant_id=t.variant_id and r.is_active
        and r.effective_from<=now() and (r.effective_to is null or r.effective_to>now())
    ) r on true
    where v.id is null or p.id is null or r.id is null
  ) then raise exception 'active component recipe is required for every order line' using errcode='23514'; end if;

  if exists (
    with targets as (
      select oi.product_variant_id as variant_id
      from public.order_items oi where oi.order_id=p_order_id and oi.product_variant_id is not null
      union
      select ci.component_variant_id
      from public.order_items oi join public.combo_items ci on ci.combo_product_id=oi.combo_product_id
      where oi.order_id=p_order_id and oi.combo_product_id is not null
    )
    select 1
    from targets t join public.recipes r on r.product_variant_id=t.variant_id
      and r.is_active and r.effective_from<=now() and (r.effective_to is null or r.effective_to>now())
    join public.recipe_items ri on ri.recipe_id=r.id
    join public.ingredients i on i.id=ri.ingredient_id
    left join public.ingredient_unit_conversions c on c.ingredient_id=i.id and c.unit=ri.unit
    where not i.is_active or (ri.unit<>i.base_unit and c.factor_to_base is null)
  ) then raise exception 'recipe unit conversion is missing' using errcode='23514'; end if;

  return query
  with targets as (
    select oi.product_variant_id as variant_id,oi.quantity::numeric as multiplier
    from public.order_items oi where oi.order_id=p_order_id and oi.product_variant_id is not null
    union all
    select ci.component_variant_id,(oi.quantity*ci.quantity)::numeric as multiplier
    from public.order_items oi join public.combo_items ci on ci.combo_product_id=oi.combo_product_id
    where oi.order_id=p_order_id and oi.combo_product_id is not null
  )
  select ri.ingredient_id,
    sum(ri.quantity * case when ri.unit=i.base_unit then 1 else c.factor_to_base end * t.multiplier)::numeric(18,6)
  from targets t
  join public.recipes r on r.product_variant_id=t.variant_id and r.is_active
    and r.effective_from<=now() and (r.effective_to is null or r.effective_to>now())
  join public.recipe_items ri on ri.recipe_id=r.id
  join public.ingredients i on i.id=ri.ingredient_id
  left join public.ingredient_unit_conversions c on c.ingredient_id=i.id and c.unit=ri.unit
  group by ri.ingredient_id;
end $$;
revoke all on function public._order_inventory_requirements(uuid) from public,anon,authenticated;

drop function public.place_online_order(jsonb,text,text,text,public.payment_method,text,text,uuid);
create function public.place_online_order(
  p_items jsonb,p_fulfillment public.fulfillment_type,p_guest_name text,p_guest_phone text,
  p_guest_email text,p_payment_method public.payment_method,p_idempotency_key text,
  p_note text default null,p_bank_settings_version uuid default null,p_table_id uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_bank public.bank_transfer_settings;
  v_bank_found boolean:=false;
  v_result jsonb;
  v_snapshot jsonb;
  v_order_id uuid;
  v_session_id uuid;
  v_existing_table_id uuid;
  v_replayed boolean;
begin
  if p_fulfillment not in ('pickup','dine_in')
     or (p_fulfillment='pickup' and p_table_id is not null) then
    raise exception 'choose pickup or dine-in; table is optional' using errcode='22023';
  end if;
  if length(coalesce(p_note,''))>500 then raise exception 'note exceeds allowed length' using errcode='22023'; end if;
  if p_payment_method='bank_transfer' then
    select * into v_bank from public.bank_transfer_settings where id=1 for share;
    v_bank_found:=found;
  end if;
  v_result:=public._create_order_core('online',p_fulfillment,p_items,p_idempotency_key,
    p_payment_method,p_guest_name,p_guest_phone,p_guest_email,null,p_note,null);
  if v_result ? 'error_code' then return v_result; end if;
  v_order_id:=(v_result->>'order_id')::uuid;
  v_replayed:=coalesce((v_result->>'replayed')::boolean,false);

  if v_replayed and p_fulfillment='dine_in' then
    select st.table_id into v_existing_table_id
    from public.orders o
    left join public.table_session_tables st on st.session_id=o.table_session_id
      and st.unlinked_at is null
    where o.id=v_order_id
    order by st.linked_at desc limit 1;
    if v_existing_table_id is distinct from p_table_id then
      raise exception 'idempotency key was already used with a different table selection' using errcode='22023';
    end if;
  end if;

  if not v_replayed and p_payment_method='bank_transfer' then
    if not v_bank_found or not v_bank.is_enabled
       or p_bank_settings_version is distinct from v_bank.config_version then
      raise exception 'bank transfer is disabled or settings changed; reload checkout' using errcode='22023';
    end if;
    v_snapshot:=jsonb_build_object(
      'bank_name',v_bank.bank_name,'bank_bin',v_bank.bank_bin,
      'account_number',v_bank.account_number,'account_holder',v_bank.account_holder,
      'qr_path',v_bank.qr_path,'config_version',v_bank.config_version);
    update public.payments set bank_transfer_snapshot=v_snapshot
    where order_id=v_order_id and method='bank_transfer';
  elsif p_payment_method='bank_transfer' then
    select bank_transfer_snapshot into v_snapshot from public.payments
    where order_id=v_order_id and method='bank_transfer';
  end if;

  if not v_replayed and p_fulfillment='dine_in' and p_table_id is not null then
    perform id from public.dining_tables where id=p_table_id and is_active for update;
    if not found or exists(
      select 1 from public.table_session_tables st join public.table_sessions s on s.id=st.session_id
      where st.table_id=p_table_id and st.unlinked_at is null and s.status in ('open','closing')
    ) then
      raise exception 'selected table is no longer available' using errcode='23505';
    end if;
    insert into public.table_sessions(status,opened_by,note)
    values('open',null,'Guest dine-in order '||(v_result->>'order_number')) returning id into v_session_id;
    insert into public.table_session_tables(session_id,table_id) values(v_session_id,p_table_id);
    update public.orders set table_session_id=v_session_id where id=v_order_id;
    insert into public.audit_logs(actor_id,action,entity_type,entity_id,details)
    values(null,'guest.table_session.open','table_session',v_session_id::text,
      jsonb_build_object('order_number',v_result->>'order_number','table_id',p_table_id));
  end if;

  return v_result||jsonb_build_object(
    'fulfillment',p_fulfillment,'table_id',p_table_id,
    'bank_transfer_snapshot',v_snapshot);
end $$;
revoke all on function public.place_online_order(jsonb,public.fulfillment_type,text,text,text,public.payment_method,text,text,uuid,uuid) from public;
grant execute on function public.place_online_order(jsonb,public.fulfillment_type,text,text,text,public.payment_method,text,text,uuid,uuid) to anon,authenticated;

commit;

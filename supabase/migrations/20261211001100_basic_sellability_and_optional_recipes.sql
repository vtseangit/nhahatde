begin;

-- BASIC stock controls are owner-managed sellability. A null quantity is not
-- interpreted as zero and no opening balance is fabricated.
alter table public.product_variants
  add column if not exists is_available boolean not null default true;

-- QR checkout creates its order and its table session atomically in one RPC.
-- Defer the dine-in link invariant until the wrapper has attached that session.
do $$ declare c record; begin
  for c in select conname from pg_catalog.pg_constraint
    where conrelid='public.orders'::regclass and contype='c'
      and pg_catalog.pg_get_constraintdef(oid) ilike '%fulfillment%'
      and pg_catalog.pg_get_constraintdef(oid) ilike '%table_session_id%'
  loop execute format('alter table public.orders drop constraint %I',c.conname); end loop;
end $$;
create or replace function public._ensure_dine_in_has_table_session()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists(select 1 from public.orders o where o.id=new.id and o.fulfillment='dine_in' and o.table_session_id is null) then
    raise exception 'dine-in order must be attached to a table session' using errcode='23514';
  end if;
  return null;
end;
$$;
drop trigger if exists orders_dine_in_session_check on public.orders;
create constraint trigger orders_dine_in_session_check
  after insert or update on public.orders
  deferrable initially deferred for each row
  execute function public._ensure_dine_in_has_table_session();
revoke all on function public._ensure_dine_in_has_table_session() from public,anon,authenticated;

-- A configured recipe continues to reserve/consume inventory as before, while
-- products without recipes can be sold under the BASIC stock model.
create or replace function public._order_inventory_requirements(p_order_id uuid)
returns table (ingredient_id uuid, quantity_base numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (
    select 1
    from public.order_items oi
    join public.recipes r on r.is_active
      and r.effective_from <= now()
      and (r.effective_to is null or r.effective_to > now())
      and ((oi.product_variant_id is not null and r.product_variant_id = oi.product_variant_id)
        or (oi.combo_product_id is not null and r.combo_product_id = oi.combo_product_id))
    where oi.order_id = p_order_id
      and not exists (select 1 from public.recipe_items ri where ri.recipe_id = r.id)
  ) then
    raise exception 'active recipe must contain at least one ingredient' using errcode = '23514';
  end if;

  if exists (
    select 1
    from public.order_items oi
    join public.recipes r on r.is_active
      and r.effective_from <= now()
      and (r.effective_to is null or r.effective_to > now())
      and ((oi.product_variant_id is not null and r.product_variant_id = oi.product_variant_id)
        or (oi.combo_product_id is not null and r.combo_product_id = oi.combo_product_id))
    join public.recipe_items ri on ri.recipe_id = r.id
    join public.ingredients i on i.id = ri.ingredient_id
    left join public.ingredient_unit_conversions c
      on c.ingredient_id = ri.ingredient_id and c.unit = ri.unit
    where oi.order_id = p_order_id and (not i.is_active or (ri.unit <> i.base_unit and c.factor_to_base is null))
  ) then
    raise exception 'recipe unit conversion is missing' using errcode = '23514';
  end if;

  return query
  select ri.ingredient_id,
         sum(ri.quantity * case when ri.unit = i.base_unit then 1 else c.factor_to_base end * oi.quantity)::numeric(18,6)
  from public.order_items oi
  join public.recipes r on r.is_active
    and r.effective_from <= now()
    and (r.effective_to is null or r.effective_to > now())
    and ((oi.product_variant_id is not null and r.product_variant_id = oi.product_variant_id)
      or (oi.combo_product_id is not null and r.combo_product_id = oi.combo_product_id))
  join public.recipe_items ri on ri.recipe_id = r.id
  join public.ingredients i on i.id = ri.ingredient_id
  left join public.ingredient_unit_conversions c
    on c.ingredient_id = ri.ingredient_id and c.unit = ri.unit
  where oi.order_id = p_order_id
  group by ri.ingredient_id;
end;
$$;
revoke all on function public._order_inventory_requirements(uuid) from public, anon, authenticated;

-- Replace only the availability predicate in the latest pricing/order RPC.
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
  v_subtotal bigint := 0; v_lines jsonb := '[]'::jsonb;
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
      or not exists(select 1 from public.products p where p.is_active and ((not p.is_combo and exists(select 1 from public.product_variants v where v.product_id=p.id and v.is_active and v.is_available and v.price_vnd>0)) or (p.is_combo and exists(select 1 from public.combos c where c.product_id=p.id and c.is_active and c.price_vnd>0)))) then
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
    if v_line ? 'option_ids' and jsonb_typeof(v_line->'option_ids')<>'array' then raise exception 'option_ids must be an array' using errcode='22023'; end if;
    v_options:=coalesce(array(select value::uuid from jsonb_array_elements_text(coalesce(v_line->'option_ids','[]'::jsonb))),array[]::uuid[]);
    if cardinality(v_options)<>(select count(distinct x) from unnest(v_options) x) then raise exception 'duplicate option selection' using errcode='22023'; end if;
    if v_variant_id is not null then
      select p.id,p.name,v.name,v.price_vnd into v_product_id,v_product_name,v_variant_name,v_unit_price from public.product_variants v join public.products p on p.id=v.product_id where v.id=v_variant_id and v.is_active and v.is_available and p.is_active and not p.is_combo;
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
    v_subtotal:=v_subtotal+v_unit_price*v_qty; v_lines:=v_lines||jsonb_build_array(jsonb_build_object('variant_id',v_variant_id,'combo_id',v_combo_id,'quantity',v_qty,'unit_price_vnd',v_unit_price,'snapshot',v_line_snapshot,'options',v_options_snapshot));
  end loop;
  if v_subtotal<=0 then raise exception 'order total must be positive' using errcode='22023'; end if;
  insert into public.orders(channel,fulfillment,status,guest_name,guest_phone,guest_email,guest_address,public_token_hash,subtotal_vnd,discount_vnd,tax_vnd,total_vnd,note,table_session_id,created_by)
  values(p_channel,p_fulfillment,'placed',nullif(trim(p_guest_name),''),nullif(trim(p_guest_phone),''),nullif(trim(p_guest_email),''),p_guest_address,case when p_channel='online' then extensions.digest(convert_to(p_idempotency_key,'UTF8'),'sha256') else null end,v_subtotal,0,0,v_subtotal,nullif(trim(p_note),''),p_table_session_id,v_actor) returning * into v_order;
  for v_line in select value from jsonb_array_elements(v_lines) loop insert into public.order_items(order_id,product_variant_id,combo_product_id,item_snapshot,quantity,unit_price_vnd,selected_options) values(v_order.id,nullif(v_line->>'variant_id','')::uuid,nullif(v_line->>'combo_id','')::uuid,v_line->'snapshot',(v_line->>'quantity')::integer,(v_line->>'unit_price_vnd')::bigint,coalesce(v_line->'options','[]'::jsonb)); end loop;
  insert into public.payments(order_id,method,status,amount_vnd,captured_at) values(v_order.id,p_payment_method,'pending',v_order.total_vnd,null);
  insert into public.order_status_events(order_id,from_status,to_status,actor_id,note) values(v_order.id,null,'placed',v_actor,'Order created by trusted RPC');
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(v_actor,'order.create','order',v_order.id::text,jsonb_build_object('channel',p_channel,'fulfillment',p_fulfillment,'total_vnd',v_order.total_vnd));
  perform public._reserve_order_inventory(v_order.id);
  update public.idempotency_keys set result_order_id=v_order.id where id=v_key.id;
  return jsonb_build_object('order_id',v_order.id,'order_number',v_order.order_number,'status',v_order.status,'total_vnd',v_order.total_vnd,'tracking_token',case when p_channel='online' then p_idempotency_key else null end,'replayed',false);
end;
$$;
revoke all on function public._create_order_core(public.order_channel,public.fulfillment_type,jsonb,text,public.payment_method,text,text,text,jsonb,text,uuid) from public,anon,authenticated;

-- Throttle anonymous order lookups per gateway-observed client IP. Store only
-- a short-lived hash; never rate-limit by order number, which could lock out
-- the owner of a known order number.
create table if not exists public.order_lookup_rate_limits (
  client_hash bytea primary key check(octet_length(client_hash)=32),
  window_started_at timestamptz not null,
  attempt_count integer not null check(attempt_count>0)
);
create index if not exists order_lookup_rate_limits_window_idx on public.order_lookup_rate_limits(window_started_at);
alter table public.order_lookup_rate_limits enable row level security;
revoke all on public.order_lookup_rate_limits from public,anon,authenticated;

create or replace function public._allow_order_lookup()
returns boolean language plpgsql security definer set search_path='' as $$
declare v_headers jsonb; v_ip text; v_hash bytea; v_count integer;
begin
  begin
    v_headers:=coalesce(nullif(pg_catalog.current_setting('request.headers',true),''),'{}')::jsonb;
  exception when others then v_headers:='{}'::jsonb;
  end;
  v_ip:=coalesce(v_headers->>'cf-connecting-ip',v_headers->>'x-real-ip',pg_catalog.split_part(coalesce(v_headers->>'x-forwarded-for',''),',',1));
  v_ip:=nullif(pg_catalog.btrim(v_ip),'');
  if v_ip is null or pg_catalog.length(v_ip)>64 then return true; end if;
  v_hash:=extensions.digest(pg_catalog.convert_to(v_ip,'UTF8'),'sha256');
  delete from public.order_lookup_rate_limits where window_started_at < pg_catalog.now()-interval '2 hours';
  insert into public.order_lookup_rate_limits(client_hash,window_started_at,attempt_count) values(v_hash,pg_catalog.date_trunc('minute',pg_catalog.now()),1)
  on conflict(client_hash) do update
    set attempt_count=case when public.order_lookup_rate_limits.window_started_at < pg_catalog.date_trunc('minute',pg_catalog.now()) then 1 else public.order_lookup_rate_limits.attempt_count+1 end,
        window_started_at=case when public.order_lookup_rate_limits.window_started_at < pg_catalog.date_trunc('minute',pg_catalog.now()) then pg_catalog.date_trunc('minute',pg_catalog.now()) else public.order_lookup_rate_limits.window_started_at end
  returning attempt_count into v_count;
  return v_count<=30;
end;
$$;
revoke all on function public._allow_order_lookup() from public,anon,authenticated;

create or replace function public.get_public_order_status(p_order_number bigint,p_tracking_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_order public.orders; v_allowed boolean;
begin
  v_allowed:=public._allow_order_lookup();
  if not v_allowed then return jsonb_build_object('error_code','not_found'); end if;
  select * into v_order from public.orders o
  where o.order_number=p_order_number
    and o.public_token_hash=extensions.digest(pg_catalog.convert_to(coalesce(p_tracking_token,''),'UTF8'),'sha256');
  if not found then return jsonb_build_object('error_code','not_found'); end if;
  return jsonb_build_object('order_number',v_order.order_number,'status',v_order.status,'fulfillment',v_order.fulfillment,'total_vnd',v_order.total_vnd,'currency',v_order.currency,'created_at',v_order.created_at,
    'items',coalesce((select jsonb_agg(jsonb_build_object('snapshot',oi.item_snapshot,'quantity',oi.quantity,'line_total_vnd',oi.line_total_vnd) order by oi.created_at) from public.order_items oi where oi.order_id=v_order.id),'[]'::jsonb));
end;
$$;
revoke all on function public.get_public_order_status(bigint,text) from public;
grant execute on function public.get_public_order_status(bigint,text) to anon,authenticated;

commit;

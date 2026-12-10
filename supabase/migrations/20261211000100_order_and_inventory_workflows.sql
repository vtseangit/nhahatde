begin;

-- Local database contracts only. This file must be reviewed and applied by the owner.
alter table public.store_settings
  add column if not exists phone text,
  add column if not exists address text,
  add column if not exists business_hours_start time not null default time '10:00',
  add column if not exists business_hours_end time not null default time '23:00',
  add column if not exists is_accepting_orders boolean not null default false;

update public.store_settings
set phone = coalesce(phone, '0373000300')
where id = 1 and phone is null;

create table if not exists public.ingredient_unit_conversions (
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  unit text not null check (length(trim(unit)) between 1 and 32),
  factor_to_base numeric(18,8) not null check (factor_to_base > 0),
  created_at timestamptz not null default now(),
  primary key (ingredient_id, unit)
);

alter table public.inventory_ledger
  add column if not exists quantity_base numeric(18,6),
  add column if not exists unit_cost_base_vnd bigint;

-- Existing rows can be normalized only when they already use the ingredient base unit.
update public.inventory_ledger l
set quantity_base = l.quantity,
    unit_cost_base_vnd = l.unit_cost_vnd
from public.ingredients i
where i.id = l.ingredient_id
  and l.unit = i.base_unit
  and l.quantity_base is null;

create table if not exists public.order_stock_reservations (
  order_id uuid not null references public.orders(id) on delete restrict,
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  quantity_base numeric(18,6) not null check (quantity_base > 0),
  created_at timestamptz not null default now(),
  released_at timestamptz,
  primary key (order_id, ingredient_id)
);
create table if not exists public.guest_order_rate_limits (
  contact_hash text primary key check (contact_hash ~ '^[0-9a-f]{64}$'),
  hour_bucket timestamptz not null,
  order_count integer not null check (order_count > 0),
  updated_at timestamptz not null default now()
);
create index if not exists order_stock_reservations_active_idx
  on public.order_stock_reservations(ingredient_id) where released_at is null;

create unique index if not exists recipes_one_active_variant_uq
  on public.recipes(product_variant_id)
  where product_variant_id is not null and is_active;
create unique index if not exists recipes_one_active_combo_uq
  on public.recipes(combo_product_id)
  where combo_product_id is not null and is_active;
create unique index if not exists inventory_ledger_single_reversal_uq
  on public.inventory_ledger(reverses_id)
  where movement_type = 'reversal' and reverses_id is not null;
create unique index if not exists table_session_one_active_link_per_table_uq
  on public.table_session_tables(table_id)
  where unlinked_at is null;

alter table public.ingredient_unit_conversions enable row level security;
alter table public.order_stock_reservations enable row level security;
alter table public.guest_order_rate_limits enable row level security;
create policy owner_select on public.ingredient_unit_conversions
  for select to authenticated using (public.is_store_owner());
create policy owner_insert on public.ingredient_unit_conversions
  for insert to authenticated with check (public.is_store_owner());
create policy owner_update on public.ingredient_unit_conversions
  for update to authenticated using (public.is_store_owner()) with check (public.is_store_owner());
create policy owner_delete on public.ingredient_unit_conversions
  for delete to authenticated using (public.is_store_owner());
create policy owner_select on public.order_stock_reservations
  for select to authenticated using (public.is_store_owner());

-- Private helper: resolve a recipe to the ingredient's canonical unit.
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
    left join lateral (
      select r.id
      from public.recipes r
      where r.is_active
        and r.effective_from <= now()
        and (r.effective_to is null or r.effective_to > now())
        and ((oi.product_variant_id is not null and r.product_variant_id = oi.product_variant_id)
          or (oi.combo_product_id is not null and r.combo_product_id = oi.combo_product_id))
    ) active_recipe on true
    where oi.order_id = p_order_id and active_recipe.id is null
  ) then
    raise exception 'active recipe is required for every order line' using errcode = '23514';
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

-- Reserve stock at order placement; consume only when the owner accepts the order.
create or replace function public._reserve_order_inventory(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_req record; v_on_hand numeric; v_reserved numeric;
begin
  perform i.id
  from public.ingredients i
  join public._order_inventory_requirements(p_order_id) r on r.ingredient_id = i.id
  order by i.id for update of i;

  for v_req in select * from public._order_inventory_requirements(p_order_id) order by ingredient_id loop
    if exists (select 1 from public.inventory_ledger l where l.ingredient_id = v_req.ingredient_id and (l.quantity_base is null or l.unit_cost_base_vnd is null)) then
      raise exception 'legacy inventory units or costs need owner reconciliation before ordering' using errcode = '23514';
    end if;
    select coalesce(sum(l.quantity_base), 0) into v_on_hand
    from public.inventory_ledger l where l.ingredient_id = v_req.ingredient_id;
    select coalesce(sum(r.quantity_base), 0) into v_reserved
    from public.order_stock_reservations r
    where r.ingredient_id = v_req.ingredient_id and r.released_at is null;
    if v_on_hand - v_reserved < v_req.quantity_base then
      raise exception 'insufficient available inventory for ingredient %', v_req.ingredient_id using errcode = '23514';
    end if;
    insert into public.order_stock_reservations(order_id, ingredient_id, quantity_base)
    values (p_order_id, v_req.ingredient_id, v_req.quantity_base);
  end loop;
end;
$$;
revoke all on function public._reserve_order_inventory(uuid) from public, anon, authenticated;

-- Owner-only, canonical-unit, append-only inventory posting.
create or replace function public.post_inventory_movement(
  p_ingredient_id uuid, p_type public.inventory_movement_type, p_quantity numeric,
  p_unit text, p_unit_cost_vnd bigint, p_source_type text, p_source_id text,
  p_idempotency_key text, p_reverses_id uuid default null, p_note text default null
) returns public.inventory_ledger
language plpgsql security definer set search_path = '' as $$
declare
  v_ingredient public.ingredients; v_factor numeric; v_quantity_base numeric;
  v_cost_base bigint; v_balance numeric; v_reserved numeric;
  v_row public.inventory_ledger; v_existing public.inventory_ledger;
  v_original public.inventory_ledger;
begin
  if not public.is_store_owner() then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_type = 'sale_consumption' then raise exception 'sale consumption is order-controlled' using errcode = '42501'; end if;
  select * into v_ingredient from public.ingredients where id = p_ingredient_id for update;
  if not found then raise exception 'ingredient not found' using errcode = 'P0002'; end if;

  if p_type = 'reversal' then
    if p_reverses_id is null then raise exception 'reversal source is required' using errcode = '22023'; end if;
    select * into v_original from public.inventory_ledger where id = p_reverses_id and ingredient_id = p_ingredient_id for update;
    if not found or v_original.quantity_base is null or exists (select 1 from public.inventory_ledger where reverses_id = p_reverses_id and movement_type = 'reversal') then
      raise exception 'movement already reversed or not found' using errcode = '22023';
    end if;
    p_quantity := -v_original.quantity;
    p_unit := v_original.unit;
    p_unit_cost_vnd := v_original.unit_cost_vnd;
    v_quantity_base := -v_original.quantity_base;
    v_cost_base := v_original.unit_cost_base_vnd;
  else
    if p_reverses_id is not null or p_quantity is null or p_quantity = 0
      or p_unit is null or length(trim(p_unit)) = 0
      or p_unit_cost_vnd is null or p_unit_cost_vnd < 0
      or p_source_type is null or length(trim(p_source_type)) = 0
      or p_source_id is null or length(trim(p_source_id)) = 0
      or p_idempotency_key is null or length(trim(p_idempotency_key)) < 16 then
      raise exception 'invalid inventory movement input' using errcode = '22023';
    end if;
    if p_type in ('receipt','return') and p_quantity < 0 then raise exception 'receipt and return quantities must be positive' using errcode = '22023'; end if;
    if p_type = 'waste' and p_quantity > 0 then raise exception 'waste quantity must be negative' using errcode = '22023'; end if;
    if p_unit = v_ingredient.base_unit then v_factor := 1;
    else select factor_to_base into v_factor from public.ingredient_unit_conversions where ingredient_id=p_ingredient_id and unit=p_unit;
    end if;
    if v_factor is null then raise exception 'unit conversion is not configured' using errcode = '22023'; end if;
    v_quantity_base := p_quantity * v_factor;
    v_cost_base := floor(p_unit_cost_vnd / v_factor)::bigint;
  end if;

  if p_idempotency_key is null or length(trim(p_idempotency_key)) < 16 then raise exception 'invalid idempotency key' using errcode = '22023'; end if;
  insert into public.inventory_ledger(ingredient_id,movement_type,quantity,unit,unit_cost_vnd,quantity_base,unit_cost_base_vnd,source_type,source_id,idempotency_key,reverses_id,actor_id,note)
  values(p_ingredient_id,p_type,p_quantity,p_unit,p_unit_cost_vnd,v_quantity_base,v_cost_base,p_source_type,p_source_id,p_idempotency_key,p_reverses_id,auth.uid(),p_note)
  on conflict(idempotency_key) do nothing returning * into v_row;
  if not found then
    select * into v_existing from public.inventory_ledger where idempotency_key=p_idempotency_key;
    if (v_existing.ingredient_id,v_existing.movement_type,v_existing.quantity_base,v_existing.unit_cost_base_vnd,v_existing.source_type,v_existing.source_id,v_existing.reverses_id)
       is distinct from (p_ingredient_id,p_type,v_quantity_base,v_cost_base,p_source_type,p_source_id,p_reverses_id) then
      raise exception 'idempotency key reused with different movement' using errcode='22023';
    end if;
    return v_existing;
  end if;

  select coalesce(sum(quantity_base),0) into v_balance from public.inventory_ledger where ingredient_id=p_ingredient_id;
  select coalesce(sum(quantity_base),0) into v_reserved from public.order_stock_reservations where ingredient_id=p_ingredient_id and released_at is null;
  if v_balance < v_reserved then raise exception 'movement would consume reserved stock' using errcode='23514'; end if;
  if v_balance < 0 then raise exception 'movement would make stock negative' using errcode='23514'; end if;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,details)
  values(auth.uid(),'inventory.post','inventory_ledger',v_row.id::text,jsonb_build_object('ingredient_id',p_ingredient_id,'type',p_type,'quantity_base',v_quantity_base,'source_type',p_source_type,'source_id',p_source_id));
  return v_row;
end;
$$;
revoke all on function public.post_inventory_movement(uuid,public.inventory_movement_type,numeric,text,bigint,text,text,text,uuid,text) from public;
grant execute on function public.post_inventory_movement(uuid,public.inventory_movement_type,numeric,text,bigint,text,text,text,uuid,text) to authenticated;

create or replace function public._consume_order_inventory(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_req record; v_on_hand numeric; v_stock_value numeric; v_reserved numeric; v_unit_cost bigint; v_base_unit text;
begin
  perform i.id
  from public.ingredients i
  join public._order_inventory_requirements(p_order_id) r on r.ingredient_id=i.id
  order by i.id for update of i;

  for v_req in select * from public._order_inventory_requirements(p_order_id) order by ingredient_id loop
    if exists (select 1 from public.inventory_ledger l where l.ingredient_id=v_req.ingredient_id and (l.quantity_base is null or l.unit_cost_base_vnd is null)) then
      raise exception 'inventory ledger needs unit or cost reconciliation' using errcode='23514';
    end if;
    select coalesce(sum(quantity_base),0),coalesce(sum(quantity_base*unit_cost_base_vnd),0)
      into v_on_hand,v_stock_value from public.inventory_ledger where ingredient_id=v_req.ingredient_id;
    select coalesce(sum(quantity_base),0) into v_reserved from public.order_stock_reservations
      where ingredient_id=v_req.ingredient_id and released_at is null and order_id<>p_order_id;
    if v_on_hand - v_reserved < v_req.quantity_base or v_on_hand <= 0 or v_stock_value < 0 then
      raise exception 'insufficient inventory at order acceptance' using errcode='23514';
    end if;
    select base_unit into v_base_unit from public.ingredients where id=v_req.ingredient_id;
    v_unit_cost := floor(v_stock_value/v_on_hand)::bigint;
    insert into public.inventory_ledger(ingredient_id,movement_type,quantity,unit,unit_cost_vnd,quantity_base,unit_cost_base_vnd,source_type,source_id,idempotency_key,actor_id,note)
    values(v_req.ingredient_id,'sale_consumption',-v_req.quantity_base,v_base_unit,v_unit_cost,-v_req.quantity_base,v_unit_cost,'order',p_order_id::text,'order-consume:'||p_order_id::text||':'||v_req.ingredient_id::text,auth.uid(),'Stock consumed when order accepted');
    insert into public.audit_logs(actor_id,action,entity_type,entity_id,details)
    values(auth.uid(),'inventory.sale_consumption','order',p_order_id::text,jsonb_build_object('ingredient_id',v_req.ingredient_id,'quantity_base',v_req.quantity_base,'unit_cost_base_vnd',v_unit_cost));
  end loop;
  update public.order_stock_reservations set released_at=now() where order_id=p_order_id and released_at is null;
end;
$$;
revoke all on function public._consume_order_inventory(uuid) from public,anon,authenticated;

create or replace function public._release_order_reservation(p_order_id uuid,p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_movement record;
begin
  update public.order_stock_reservations set released_at=now()
    where order_id=p_order_id and released_at is null;
  for v_movement in
    select * from public.inventory_ledger
    where source_type='order' and source_id=p_order_id::text and movement_type='sale_consumption'
    order by ingredient_id
  loop
    insert into public.inventory_ledger(ingredient_id,movement_type,quantity,unit,unit_cost_vnd,quantity_base,unit_cost_base_vnd,source_type,source_id,idempotency_key,reverses_id,actor_id,note)
    values(v_movement.ingredient_id,'reversal',-v_movement.quantity,v_movement.unit,v_movement.unit_cost_vnd,-v_movement.quantity_base,v_movement.unit_cost_base_vnd,'order_cancel',p_order_id::text,'order-reverse:'||v_movement.id::text,v_movement.id,auth.uid(),p_note);
  end loop;
end;
$$;
revoke all on function public._release_order_reservation(uuid,text) from public,anon,authenticated;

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
  if p_to='accepted' then perform public._consume_order_inventory(p_order_id); end if;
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

-- Trusted pricing, option validation, inventory reservation and payment creation.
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
  if p_channel='online' and (p_fulfillment<>'pickup' or p_table_session_id is not null) then
    raise exception 'online orders currently support pickup only' using errcode='22023';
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
revoke all on function public._create_order_core(public.order_channel,public.fulfillment_type,jsonb,text,public.payment_method,text,text,text,jsonb,text,uuid) from public,anon,authenticated;

create or replace function public.create_pos_order(
  p_items jsonb,p_fulfillment public.fulfillment_type,p_payment_method public.payment_method,
  p_idempotency_key text,p_table_session_id uuid default null,p_note text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_store_owner() then raise exception 'not authorized' using errcode='42501'; end if;
  return public._create_order_core('pos',p_fulfillment,p_items,p_idempotency_key,p_payment_method,null,null,null,null,p_note,p_table_session_id);
end;
$$;
revoke all on function public.create_pos_order(jsonb,public.fulfillment_type,public.payment_method,text,uuid,text) from public;
grant execute on function public.create_pos_order(jsonb,public.fulfillment_type,public.payment_method,text,uuid,text) to authenticated;

create or replace function public.place_online_order(
  p_items jsonb,p_guest_name text,p_guest_phone text,p_guest_email text,
  p_payment_method public.payment_method,p_idempotency_key text,p_note text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  return public._create_order_core('online','pickup',p_items,p_idempotency_key,p_payment_method,p_guest_name,p_guest_phone,p_guest_email,null,p_note,null);
end;
$$;
revoke all on function public.place_online_order(jsonb,text,text,text,public.payment_method,text,text) from public;
grant execute on function public.place_online_order(jsonb,text,text,text,public.payment_method,text,text) to anon,authenticated;

create or replace function public.get_public_order_status(p_order_number bigint,p_tracking_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when o.id is null then jsonb_build_object('error_code','not_found')
    else jsonb_build_object('order_number',o.order_number,'status',o.status,'fulfillment',o.fulfillment,'total_vnd',o.total_vnd,'currency',o.currency,'created_at',o.created_at,
      'items',coalesce((select jsonb_agg(jsonb_build_object('snapshot',oi.item_snapshot,'quantity',oi.quantity,'line_total_vnd',oi.line_total_vnd) order by oi.created_at) from public.order_items oi where oi.order_id=o.id),'[]'::jsonb)) end
  from (select 1) seed
  left join public.orders o on o.order_number=p_order_number and o.public_token_hash=extensions.digest(convert_to(coalesce(p_tracking_token,''),'UTF8'),'sha256')
$$;
revoke all on function public.get_public_order_status(bigint,text) from public;
grant execute on function public.get_public_order_status(bigint,text) to anon,authenticated;

create or replace function public.open_table_session(p_table_ids uuid[],p_note text default null)
returns public.table_sessions language plpgsql security definer set search_path = '' as $$
declare v_session public.table_sessions; v_table_count integer;
begin
  if not public.is_store_owner() then raise exception 'not authorized' using errcode='42501'; end if;
  if p_table_ids is null or cardinality(p_table_ids)<1 or cardinality(p_table_ids)>8
    or cardinality(p_table_ids)<>(select count(distinct x) from unnest(p_table_ids) x) then
    raise exception 'select between 1 and 8 unique tables' using errcode='22023';
  end if;
  perform id from public.dining_tables where id=any(p_table_ids) and is_active order by id for update;
  get diagnostics v_table_count = row_count;
  if v_table_count<>cardinality(p_table_ids) then raise exception 'table not found or inactive' using errcode='P0002'; end if;
  if exists(select 1 from public.table_session_tables st join public.table_sessions s on s.id=st.session_id where st.table_id=any(p_table_ids) and st.unlinked_at is null and s.status in ('open','closing')) then
    raise exception 'one or more tables already have an active session' using errcode='23505';
  end if;
  insert into public.table_sessions(status,opened_by,note) values('open',auth.uid(),p_note) returning * into v_session;
  insert into public.table_session_tables(session_id,table_id) select v_session.id,x from unnest(p_table_ids) x;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'table.open','table_session',v_session.id::text,jsonb_build_object('tables',p_table_ids));
  return v_session;
end;
$$;
revoke all on function public.open_table_session(uuid[],text) from public;
grant execute on function public.open_table_session(uuid[],text) to authenticated;

create or replace function public.merge_table_sessions(p_target_session_id uuid,p_source_session_id uuid,p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_target public.table_sessions; v_source public.table_sessions;
begin
  if not public.is_store_owner() then raise exception 'not authorized' using errcode='42501'; end if;
  if p_target_session_id=p_source_session_id then raise exception 'source and target must differ' using errcode='22023'; end if;
  perform id from public.table_sessions where id in (p_target_session_id,p_source_session_id) order by id for update;
  select * into v_target from public.table_sessions where id=p_target_session_id;
  if not found then raise exception 'target session not found' using errcode='P0002'; end if;
  select * into v_source from public.table_sessions where id=p_source_session_id;
  if not found then raise exception 'source session not found' using errcode='P0002'; end if;
  if v_target.status<>'open' or v_source.status<>'open' then raise exception 'both sessions must be open' using errcode='22023'; end if;
  if exists(select 1 from public.orders where table_session_id=p_source_session_id and status not in ('completed','cancelled')) then
    raise exception 'source session has unsettled orders' using errcode='22023';
  end if;
  with moved_links as (
    update public.table_session_tables
    set unlinked_at=now()
    where session_id=p_source_session_id and unlinked_at is null
    returning table_id
  )
  insert into public.table_session_tables(session_id,table_id)
    select p_target_session_id,table_id from moved_links
    on conflict do nothing;
  update public.table_sessions set status='cancelled',closed_at=now(),closed_by=auth.uid(),note=coalesce(p_note,note) where id=p_source_session_id;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'table.merge','table_session',p_target_session_id::text,jsonb_build_object('source_session',p_source_session_id,'note',p_note));
end;
$$;
revoke all on function public.merge_table_sessions(uuid,uuid,text) from public;
grant execute on function public.merge_table_sessions(uuid,uuid,text) to authenticated;

create or replace function public.split_table_from_session(p_session_id uuid,p_table_id uuid,p_note text default null)
returns public.table_sessions language plpgsql security definer set search_path = '' as $$
declare v_source public.table_sessions; v_new public.table_sessions;
begin
  if not public.is_store_owner() then raise exception 'not authorized' using errcode='42501'; end if;
  select * into v_source from public.table_sessions where id=p_session_id for update;
  if not found then raise exception 'session not found' using errcode='P0002'; end if;
  if v_source.status<>'open' then raise exception 'session must be open' using errcode='22023'; end if;
  if (select count(*) from public.table_session_tables where session_id=p_session_id and unlinked_at is null)<=1 then raise exception 'cannot split the last active table' using errcode='22023'; end if;
  if exists(select 1 from public.orders where table_session_id=p_session_id and status not in ('completed','cancelled')) then raise exception 'session has unsettled orders' using errcode='22023'; end if;
  update public.table_session_tables set unlinked_at=now() where session_id=p_session_id and table_id=p_table_id and unlinked_at is null;
  if not found then raise exception 'table is not linked to the session' using errcode='P0002'; end if;
  insert into public.table_sessions(status,opened_by,note) values('open',auth.uid(),p_note) returning * into v_new;
  insert into public.table_session_tables(session_id,table_id) values(v_new.id,p_table_id);
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'table.split','table_session',v_new.id::text,jsonb_build_object('source_session',p_session_id,'table_id',p_table_id,'note',p_note));
  return v_new;
end;
$$;
revoke all on function public.split_table_from_session(uuid,uuid,text) from public;
grant execute on function public.split_table_from_session(uuid,uuid,text) to authenticated;

create or replace function public.move_table_between_sessions(p_from_session_id uuid,p_to_session_id uuid,p_table_id uuid,p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_from public.table_sessions; v_to public.table_sessions;
begin
  if not public.is_store_owner() then raise exception 'not authorized' using errcode='42501'; end if;
  if p_from_session_id=p_to_session_id then raise exception 'source and target must differ' using errcode='22023'; end if;
  perform id from public.table_sessions where id in (p_from_session_id,p_to_session_id) order by id for update;
  select * into v_from from public.table_sessions where id=p_from_session_id;
  if not found then raise exception 'source session not found' using errcode='P0002'; end if;
  select * into v_to from public.table_sessions where id=p_to_session_id;
  if not found then raise exception 'target session not found' using errcode='P0002'; end if;
  if v_from.status<>'open' or v_to.status<>'open' then raise exception 'both sessions must be open' using errcode='22023'; end if;
  if (select count(*) from public.table_session_tables where session_id=p_from_session_id and unlinked_at is null)<=1 then raise exception 'cannot move the last active table' using errcode='22023'; end if;
  if exists(select 1 from public.orders where table_session_id=p_from_session_id and status not in ('completed','cancelled')) then raise exception 'source session has unsettled orders' using errcode='22023'; end if;
  update public.table_session_tables set unlinked_at=now() where session_id=p_from_session_id and table_id=p_table_id and unlinked_at is null;
  if not found then raise exception 'table is not linked to the source session' using errcode='P0002'; end if;
  insert into public.table_session_tables(session_id,table_id) values(p_to_session_id,p_table_id);
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'table.move','table_session',p_to_session_id::text,jsonb_build_object('from',p_from_session_id,'table_id',p_table_id,'note',p_note));
end;
$$;
revoke all on function public.move_table_between_sessions(uuid,uuid,uuid,text) from public;
grant execute on function public.move_table_between_sessions(uuid,uuid,uuid,text) to authenticated;

commit;

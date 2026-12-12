begin;

-- Keep combo pricing and component validation, but do not require ingredient
-- recipes for a small store that manages today's availability manually.
create or replace function public.save_combo_configuration(
  p_product_id uuid,
  p_price_vnd bigint,
  p_items jsonb,
  p_is_active boolean
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  if not public.is_store_owner() then
    raise exception 'owner required' using errcode = '42501';
  end if;
  if (p_price_vnd is not null and p_price_vnd < 0)
     or p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) > 30 then
    raise exception 'invalid combo configuration' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) x(item)
    where coalesce(item->>'variant_id', '') !~* '^[0-9a-f-]{36}$'
       or coalesce(item->>'quantity', '') !~ '^[0-9]+$'
       or (item->>'quantity')::integer not between 1 and 20
  ) or exists (
    select (item->>'variant_id')::uuid
    from jsonb_array_elements(p_items) x(item)
    group by (item->>'variant_id')::uuid
    having count(*) > 1
  ) then
    raise exception 'combo components must be unique active variants with quantities 1 to 20' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.combos where product_id = p_product_id for update
  ) then
    raise exception 'combo not found' using errcode = 'P0002';
  end if;

  select count(*) into v_count from jsonb_array_elements(p_items);
  if p_is_active and (p_price_vnd is null or p_price_vnd <= 0 or v_count = 0) then
    raise exception 'publishing requires a confirmed positive price and at least one component' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) x(item)
    left join public.product_variants v on v.id = (item->>'variant_id')::uuid
    left join public.products p on p.id = v.product_id
    where v.id is null or not v.is_active or not p.is_active or p.is_combo
  ) then
    raise exception 'each component must be an active non-combo variant' using errcode = '23514';
  end if;

  delete from public.combo_items where combo_product_id = p_product_id;
  insert into public.combo_items(combo_product_id, component_variant_id, quantity, is_selectable, sort_order)
  select p_product_id, (item->>'variant_id')::uuid, (item->>'quantity')::integer, false, ordinality::integer
  from jsonb_array_elements(p_items) with ordinality x(item, ordinality);

  update public.combos set price_vnd = p_price_vnd, is_active = p_is_active where product_id = p_product_id;
  update public.products set is_active = p_is_active where id = p_product_id;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, details)
  values (
    auth.uid(),
    'combo.settings.update',
    'product',
    p_product_id::text,
    jsonb_build_object('price_vnd', p_price_vnd, 'is_active', p_is_active, 'component_count', v_count)
  );
end;
$$;

revoke all on function public.save_combo_configuration(uuid, bigint, jsonb, boolean) from public, anon;
grant execute on function public.save_combo_configuration(uuid, bigint, jsonb, boolean) to authenticated;

commit;

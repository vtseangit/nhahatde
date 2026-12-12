begin;

-- BASIC sellability must not require recipes, but configured component recipes
-- still need to reserve inventory when a fixed combo is sold.
create or replace function public._order_inventory_requirements(p_order_id uuid)
returns table (ingredient_id uuid, quantity_base numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (
    with recipe_targets as (
      select r.id as recipe_id
      from public.order_items oi
      join public.recipes r on r.product_variant_id=oi.product_variant_id
        and r.is_active and r.effective_from<=now()
        and (r.effective_to is null or r.effective_to>now())
      where oi.order_id=p_order_id and oi.product_variant_id is not null
      union all
      select r.id
      from public.order_items oi
      join public.combo_items ci on ci.combo_product_id=oi.combo_product_id and not ci.is_selectable
      join public.recipes r on r.product_variant_id=ci.component_variant_id
        and r.is_active and r.effective_from<=now()
        and (r.effective_to is null or r.effective_to>now())
      where oi.order_id=p_order_id and oi.combo_product_id is not null
      union all
      select r.id
      from public.order_items oi
      join public.recipes r on r.combo_product_id=oi.combo_product_id
        and r.is_active and r.effective_from<=now()
        and (r.effective_to is null or r.effective_to>now())
      where oi.order_id=p_order_id and oi.combo_product_id is not null
    )
    select 1 from recipe_targets t
    where not exists (select 1 from public.recipe_items ri where ri.recipe_id=t.recipe_id)
  ) then
    raise exception 'active recipe must contain at least one ingredient' using errcode='23514';
  end if;

  if exists (
    with recipe_targets as (
      select r.id as recipe_id
      from public.order_items oi
      join public.recipes r on r.product_variant_id=oi.product_variant_id
        and r.is_active and r.effective_from<=now()
        and (r.effective_to is null or r.effective_to>now())
      where oi.order_id=p_order_id and oi.product_variant_id is not null
      union all
      select r.id
      from public.order_items oi
      join public.combo_items ci on ci.combo_product_id=oi.combo_product_id and not ci.is_selectable
      join public.recipes r on r.product_variant_id=ci.component_variant_id
        and r.is_active and r.effective_from<=now()
        and (r.effective_to is null or r.effective_to>now())
      where oi.order_id=p_order_id and oi.combo_product_id is not null
      union all
      select r.id
      from public.order_items oi
      join public.recipes r on r.combo_product_id=oi.combo_product_id
        and r.is_active and r.effective_from<=now()
        and (r.effective_to is null or r.effective_to>now())
      where oi.order_id=p_order_id and oi.combo_product_id is not null
    )
    select 1
    from recipe_targets t
    join public.recipe_items ri on ri.recipe_id=t.recipe_id
    join public.ingredients i on i.id=ri.ingredient_id
    left join public.ingredient_unit_conversions c
      on c.ingredient_id=ri.ingredient_id and c.unit=ri.unit
    where not i.is_active or (ri.unit<>i.base_unit and c.factor_to_base is null)
  ) then
    raise exception 'recipe unit conversion is missing' using errcode='23514';
  end if;

  return query
  with recipe_targets as (
    select r.id as recipe_id,oi.quantity::numeric as multiplier
    from public.order_items oi
    join public.recipes r on r.product_variant_id=oi.product_variant_id
      and r.is_active and r.effective_from<=now()
      and (r.effective_to is null or r.effective_to>now())
    where oi.order_id=p_order_id and oi.product_variant_id is not null
    union all
    select r.id,(oi.quantity*ci.quantity)::numeric
    from public.order_items oi
    join public.combo_items ci on ci.combo_product_id=oi.combo_product_id and not ci.is_selectable
    join public.recipes r on r.product_variant_id=ci.component_variant_id
      and r.is_active and r.effective_from<=now()
      and (r.effective_to is null or r.effective_to>now())
    where oi.order_id=p_order_id and oi.combo_product_id is not null
    union all
    select r.id,oi.quantity::numeric
    from public.order_items oi
    join public.recipes r on r.combo_product_id=oi.combo_product_id
      and r.is_active and r.effective_from<=now()
      and (r.effective_to is null or r.effective_to>now())
    where oi.order_id=p_order_id and oi.combo_product_id is not null
  )
  select ri.ingredient_id,
    sum(ri.quantity * case when ri.unit=i.base_unit then 1 else c.factor_to_base end * t.multiplier)::numeric(18,6)
  from recipe_targets t
  join public.recipe_items ri on ri.recipe_id=t.recipe_id
  join public.ingredients i on i.id=ri.ingredient_id
  left join public.ingredient_unit_conversions c
    on c.ingredient_id=ri.ingredient_id and c.unit=ri.unit
  group by ri.ingredient_id;
end;
$$;

revoke all on function public._order_inventory_requirements(uuid) from public,anon,authenticated;

commit;

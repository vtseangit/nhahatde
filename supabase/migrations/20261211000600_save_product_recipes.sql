begin;

create or replace function public.save_product_recipe(p_product_variant_id uuid,p_items jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_recipe_id uuid;
  v_version integer;
  -- Match the transaction timestamp used by order placement eligibility checks.
  v_now timestamptz := now();
begin
  if not public.is_store_owner() then
    raise exception 'not authorized' using errcode='42501';
  end if;
  if p_product_variant_id is null or p_items is null or jsonb_typeof(p_items)<>'array'
     or jsonb_array_length(p_items)<1 or jsonb_array_length(p_items)>50 then
    raise exception 'recipe needs between 1 and 50 items' using errcode='22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as rows(item)
    where coalesce(item->>'ingredient_id','') !~* '^[0-9a-f-]{36}$'
       or coalesce(item->>'unit','') !~ '^.{1,32}$'
       or coalesce(item->>'quantity','') !~ '^[0-9]+(\.[0-9]{1,6})?$'
  ) then
    raise exception 'invalid recipe item' using errcode='22023';
  end if;
  if exists (
    select (item->>'ingredient_id')::uuid
    from jsonb_array_elements(p_items) as rows(item)
    group by (item->>'ingredient_id')::uuid having count(*)>1
  ) then
    raise exception 'duplicate recipe ingredient' using errcode='22023';
  end if;
  perform 1 from public.product_variants where id=p_product_variant_id for update;
  if not found then raise exception 'product variant not found' using errcode='P0002'; end if;
  if exists (
    select 1
    from jsonb_array_elements(p_items) as rows(item)
    join public.ingredients i on i.id=(item->>'ingredient_id')::uuid
    where not i.is_active or (item->>'quantity')::numeric<=0
       or ((item->>'unit')<>i.base_unit and not exists (
         select 1 from public.ingredient_unit_conversions c
         where c.ingredient_id=i.id and c.unit=(item->>'unit')
       ))
  ) or exists (
    select 1 from jsonb_array_elements(p_items) as rows(item)
    left join public.ingredients i on i.id=(item->>'ingredient_id')::uuid
    where i.id is null
  ) then
    raise exception 'recipe ingredient or unit is unavailable' using errcode='23514';
  end if;

  select coalesce(max(version),0)+1 into v_version
  from public.recipes where product_variant_id=p_product_variant_id;
  update public.recipes set is_active=false,
    effective_to=greatest(v_now,effective_from+interval '1 microsecond')
  where product_variant_id=p_product_variant_id and is_active;
  insert into public.recipes(product_variant_id,version,is_active,effective_from)
  values(p_product_variant_id,v_version,true,v_now) returning id into v_recipe_id;
  insert into public.recipe_items(recipe_id,ingredient_id,quantity,unit)
  select v_recipe_id,(item->>'ingredient_id')::uuid,(item->>'quantity')::numeric,item->>'unit'
  from jsonb_array_elements(p_items) as rows(item);
  return v_recipe_id;
end;
$$;

revoke all on function public.save_product_recipe(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.save_product_recipe(uuid,jsonb) to authenticated;
commit;

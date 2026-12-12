begin;

-- Give existing non-combo products a temporary editable default price when
-- they have no variants. Their product visibility stays unchanged.
insert into public.product_variants(
  product_id,
  name,
  price_vnd,
  is_active,
  is_available,
  sort_order
)
select
  p.id,
  'Mặc định',
  25000,
  true,
  true,
  0
from public.products p
where not p.is_combo
  and not exists (
    select 1
    from public.product_variants v
    where v.product_id = p.id
  )
on conflict (product_id, name) do nothing;

commit;

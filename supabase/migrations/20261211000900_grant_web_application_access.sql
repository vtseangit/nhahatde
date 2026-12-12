begin;

-- The RLS policies remain the row-level security boundary. These grants let
-- PostgREST roles reach only the rows allowed by those policies.
grant select on public.categories,
  public.products,
  public.product_variants,
  public.product_option_groups,
  public.option_groups,
  public.options,
  public.combos,
  public.combo_items,
  public.storefront_settings,
  public.storefront_bank_transfer,
  public.storefront_tables
to anon;

-- Authenticated clients need to read data; RLS policies restrict this to the
-- store owner (and profile self-read where applicable).
grant select on all tables in schema public to authenticated;

-- Direct owner-managed writes are limited to tables with matching owner
-- INSERT/UPDATE/DELETE policies. Orders, payments, and inventory movements
-- continue to use their restricted RPCs.
grant insert, update, delete on public.profiles,
  public.store_settings,
  public.categories,
  public.products,
  public.product_variants,
  public.option_groups,
  public.options,
  public.product_option_groups,
  public.combos,
  public.combo_items,
  public.customers,
  public.dining_tables,
  public.promotions,
  public.ingredients,
  public.recipes,
  public.recipe_items,
  public.expenses
to authenticated;

commit;
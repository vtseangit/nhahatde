# Supabase deployment and verification runbook

This runbook does not apply anything automatically. The repository contains proposed migrations; their presence in Git does **not** prove that PostgreSQL or PostgREST has them.

## What is known

- Local migrations run in filename order. The Dashboard Apply list below is historical; the current local chain includes `...00900` through `...01200` and is listed below. The Free staging project `fhrzlhgmbhwyjhneiosj` was manually initialized through SQL Editor with migrations 001–012. SQL Editor execution did not populate `supabase_migrations.schema_migrations`; do not use `supabase db push` or replay these files against this staging schema until a proper migration baseline is established.
- Production project `gzskvmhgillocxzifjxb` was checked in the Dashboard on 2026-12-12: project `Nha_Hat_De`, Free plan, Healthy, Singapore (`ap-southeast-1`). The migration ledger's latest observed row was `20261212000700 seed_temporary_prices`; the online order and QR resolver RPCs existed, and the table balance RPC did not. Dashboard reported **No backups**.
- At the Owner's explicit direction to finish table checkout, migration `20261212000800_storefront_table_balance.sql` was applied successfully as one transaction in Production SQL Editor on 2026-12-12. It only replaces `resolve_table_qr` to include the table ID and adds the read-only aggregate `get_storefront_table_balance`; it did not modify order, payment, menu, or inventory rows. The `NOTIFY pgrst, 'reload schema'` command succeeded; verification confirmed both RPC signatures and `anon`/`authenticated` execute grants. SQL Editor does not record a migration ledger row, so the ledger may still show 007. **Do not replay 008 or run `supabase db push` until ledger/schema are reconciled.** No verified backup/PITR restore point was available at apply time.
- Staging pgTAP suites ran after migration 012: workflow 68/68 and security 53/53. Both suites end with `ROLLBACK`. The checked-in workflow assertions were corrected for anonymous table privileges and test fixture counts; migration 012 restores optional fixed-combo component recipe reservations removed by 011.
- Before a hosted release, reconcile exact hashes, migration history and schema for every proposed migration. Stop on unexpected history or schema.
- A previous read-only catalog request returned `PGRST205`. That says PostgREST could not resolve the requested relation from its current schema cache. It does not tell us whether the SQL migration ran.
- Hosted migration history, PostgreSQL objects, grants/RLS, and RPC behavior remain unverified until checked against the project.
- Online ordering is seeded closed. BASIC checkout requires configured store contact, hours, active products and prices. Recipes and counted ingredient inventory are optional; transfer checkout additionally requires a verified receiving account and QR.

## Before applying

1. Open **Project Settings → General** (or inspect the project ref in the Dashboard URL). Confirm the project reference is exactly **`gzskvmhgillocxzifjxb`** before opening SQL Editor. Check the project name and region too. If the reference differs, stop; do not run any SQL.
2. In **Database → Backups**, confirm a recent backup/PITR restore point exists and that you know how to restore it. Record its timestamp. Do not treat a successful SQL export as a verified restore.
3. In **SQL Editor**, check whether the schema and migration history exist:

```sql
select to_regclass('public.categories') as categories,
       to_regclass('public.orders') as orders,
       to_regclass('public.inventory_ledger') as inventory_ledger,
       to_regclass('supabase_migrations.schema_migrations') as migration_history;
```

If the migration-history relation exists, inspect it before proceeding:

```sql
select version, name
from supabase_migrations.schema_migrations
order by version;
```

If application tables already exist but the migration history is absent, **do not replay the initial migration**. Compare the hosted schema to the committed files and write a reviewed forward migration instead. Never insert a guessed row into Supabase's internal migration history.

## Apply in the Dashboard

For a new, empty project only, after confirming the project ref and backup, open SQL Editor and run the complete contents of one file at a time. The numbered list below is the current local sequence; it is not an instruction to replay migrations against an existing project. Review hashes and actual schema/history first; stop on any discrepancy:

1. `supabase/migrations/20261210000100_initial_store_schema.sql`
2. `supabase/migrations/20261211000100_order_and_inventory_workflows.sql`
3. `supabase/migrations/20261211000200_confirmed_menu_seed.sql`
4. `supabase/migrations/20261211000300_harden_order_write_permissions.sql`
5. `supabase/migrations/20261211000400_restrict_owner_order_rpc_exec.sql`
6. `supabase/migrations/20261211000500_restrict_owner_rpc_exec.sql`
7. `supabase/migrations/20261211000600_save_product_recipes.sql`
8. `supabase/migrations/20261211000700_bank_transfer_settings.sql`
9. `supabase/migrations/20261211000800_storefront_operational_settings.sql`
10. `supabase/migrations/20261211000900_grant_web_application_access.sql`
11. `supabase/migrations/20261211001000_secure_table_qr_and_anonymous_checkout.sql`
12. `supabase/migrations/20261211001100_basic_sellability_and_optional_recipes.sql`
13. `supabase/migrations/20261211001200_restore_optional_combo_component_recipes.sql`

The initial and workflow migrations are one-time scripts, not rerunnable migrations. Run each exactly once and record its success. Only the catalog seed is conflict-safe to rerun; it uses `ON CONFLICT DO NOTHING` and will not update existing Owner-edited rows.

Each file has an explicit transaction. Wait for a successful result before running the next file. If a statement errors before `COMMIT`, stop and inspect the error; do not continue with later files. Do not run tests against the hosted project.

The seed uses `ON CONFLICT DO NOTHING`, so rerunning it does not replace a price or other row already edited by the Owner. Review any conflicting slug manually. It creates no paid variants for drinks without confirmed prices, and the milk-tea combo remains inactive until its composition and recipe are configured. Bank-transfer settings contain no seed row: the receiving account starts empty, transfer checkout stays disabled, and the Owner must upload a QR that passes the server-side VietQR checks in Admin Settings.

## Verify PostgreSQL objects and migration state

The SQL Editor verifies database objects, not PostgREST. On a confirmed empty project, after all thirteen scripts succeed, check:

```sql
select to_regclass('public.categories') as categories,
       to_regclass('public.orders') as orders,
       to_regclass('public.ingredient_unit_conversions') as unit_conversions,
       to_regclass('public.order_stock_reservations') as stock_reservations,
       to_regclass('public.storefront_settings') as public_store_settings,
       to_regclass('public.storefront_tables') as public_available_tables;

select to_regprocedure('public.create_pos_order(jsonb,public.fulfillment_type,public.payment_method,text,uuid,text)') as pos_rpc,
       to_regprocedure('public.place_online_order(jsonb,public.fulfillment_type,text,text,text,public.payment_method,text,text,uuid,text)') as online_rpc,
       to_regprocedure('public.get_public_order_status(bigint,text)') as tracking_rpc;

select slug, is_active from public.products order by slug;
select p.slug, v.price_vnd from public.products p
join public.product_variants v on v.product_id=p.id
where p.slug in ('mi-cay-hai-san','mi-cay-bo','mi-cay-xuc-xich','khoai-tay-chien','ca-vien-chien','pho-mai-que')
order by p.slug;

select p.slug, p.is_active as product_active,
       c.is_active as combo_active, c.price_vnd as combo_price_vnd
from public.products p left join public.combos c on c.product_id=p.id
where p.slug in ('combo-2-ly-tra-sua','tra-sua-truyen-thong','tra-sua-socola',
  'tra-sua-matcha','tra-sua-khoai-mon','hong-tra-sua','tra-dao-cam-sa')
order by p.slug;
```

Expected: the six confirmed-price products have exactly the prices listed above; drinks without confirmed prices have no priced variant and remain inactive. The 60,000 VND milk-tea combo has an inactive product and inactive combo row. The store settings row starts with online ordering disabled.

Verify privileges and RLS separately:

```sql
select c.relname, c.relrowsecurity
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in ('orders','customers','inventory_ledger','order_stock_reservations','store_settings');

select has_table_privilege('anon','public.store_settings','SELECT') as anon_can_read_private_settings,
       has_table_privilege('anon','public.storefront_settings','SELECT') as anon_can_read_public_store_name;

select tablename, policyname, roles, cmd
from pg_policies where schemaname='public'
  and tablename in ('orders','customers','inventory_ledger','order_stock_reservations')
order by tablename, policyname;

select has_function_privilege('anon','public.place_online_order(jsonb,public.fulfillment_type,text,text,text,public.payment_method,text,text,uuid,uuid)','EXECUTE') as guest_checkout_execute,
       has_function_privilege('anon','public.create_pos_order(jsonb,public.fulfillment_type,public.payment_method,text,uuid,text)','EXECUTE') as anon_pos_execute,
       has_function_privilege('authenticated','public.create_pos_order(jsonb,public.fulfillment_type,public.payment_method,text,uuid,text)','EXECUTE') as authenticated_pos_execute;
```

Expected: RLS enabled; Owner policies present; anonymous access to `store_settings` is false and access to `storefront_settings` is true; anonymous checkout execute is true; anonymous POS execute is false; authenticated POS execute is true, while the function itself rejects anyone who is not the database-backed Owner. The public storefront views expose only configured store name/address, enabled bank-transfer details, and active unoccupied table names/IDs.

## Refresh and verify PostgREST

After PostgreSQL objects and grants are confirmed, run this in SQL Editor:

```sql
notify pgrst, 'reload schema';
```

Then reload the Customer Website and verify active catalog rows through its publishable client. A `PGRST205` after the reload points back to the schema exposed to the API, grants, or a mismatch between the selected project and the project where SQL ran. Re-check the project ref and `to_regclass`; do not make tables public to hide the error. Supabase documents the schema-cache reload command in its [PostgREST refresh guide](https://supabase.com/kb/troubleshooting/refresh-postgrest-schema).

## RLS and order-flow verification

Use a local Supabase stack and `supabase test db`; the repository pgTAP tests exercise anonymous/customer denial, Owner POS creation, server-priced totals, idempotency, stock reservation/consumption/reversal, pending transfers, tracking-token privacy and table sessions. Do not invoke a real order-creation RPC on production merely to test it. The database test command is documented at [Supabase database testing](https://supabase.com/docs/guides/database/testing).

Before accepting live orders, an Owner must enter ingredients, unit conversions, recipes and opening stock with costs. The RPC rejects order creation if a recipe, conversion, reconciled ledger cost, or available stock is missing. It reserves stock on placement, consumes it on `accepted`, and reverses that consumption if an accepted/preparing order is cancelled. A legacy ledger row with a non-base unit or missing canonical quantity/cost requires explicit reconciliation before orders can use that ingredient.

The seeded store starts with `is_accepting_orders = false`. After catalog, recipes, costs, hours, and inventory have been verified, the Owner can choose to enable online orders. Transfer payments remain `pending`; the repository contains no bank provider or webhook and never confirms them automatically.

## Rollback and recovery

- Before `COMMIT`, an error aborts that script's transaction. Stop, issue `ROLLBACK` if the SQL Editor session remains in an aborted transaction, fix the migration in Git, and retry only after checking which statements committed.
- After a successful commit, treat migrations as forward-only. Do not drop these tables/functions from a database that may contain real orders or ledger history. Correct mistakes with a reviewed forward migration.
- For a new empty project with no live data, restore the backup or recreate the disposable project if a full rollback is needed. For the seed alone, keep the transactional seed uncommitted until reviewed; after it commits, remove only rows proven to be created by that seed and still unmodified. The seed intentionally has no destructive down script.

## Short Dashboard checklist

1. Confirm Dashboard project ref `gzskvmhgillocxzifjxb`; stop on any mismatch.
2. Confirm and record the usable backup/PITR restore point timestamp.
3. Run the preflight `to_regclass` and migration-history queries above. If any application table exists, or prior migration state is unclear, stop and compare the hosted schema before considering a reviewed forward migration.
4. On a new empty project only, run all thirteen migrations in the exact order listed above, one at a time. Stop at the first error. For the existing staging project, these were run manually and no migration ledger exists; do not replay them with the CLI.
5. Run the post-migration object, menu, RLS and function privilege queries above. Confirm every catalog value against owner-provided source data; do not rely on sample values as business truth.
6. Run `notify pgrst, 'reload schema';` only after PostgreSQL objects and grants pass. Verify catalog reads from the Customer Website.
7. Keep online orders disabled until recipe, conversion, opening stock and costs are entered and reviewed. Run SQL workflow tests on a local Supabase stack; never use the hosted project as the test database.

## Remaining production requirements

The migration set now supports optional public dine-in table selection, fixed combo components reserved through their active component recipes, Owner-defined low-stock thresholds, public store address, disabled-by-default bank transfer, and immutable payment-instruction snapshots for new orders. Existing payments are deliberately not backfilled with bank details. No payment-provider adapter/webhook or option-specific ingredient recipes are implemented; transfers remain pending for manual reconciliation. Production schema and settings must still be verified in the intended Supabase project before launch.

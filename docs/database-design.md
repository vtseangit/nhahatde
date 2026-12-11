# NHÀ HẠT DẺ database design

Status: local implementation includes the initial schema plus the order/inventory workflow migration and a conflict-safe seed of only Owner-confirmed catalog prices. A committed migration is not evidence that it has been applied to hosted PostgreSQL or exposed through PostgREST. See `docs/supabase-deployment-runbook.md` before enabling hosted traffic.

## Scope and assumptions

This schema supports one owner-operated store with online guest checkout and staff-entered POS orders. `auth.users` is the identity source; the first owner is provisioned explicitly by a trusted operator. No owner email, menu price, tax rate, payment provider, or stock quantity is seeded. Prices are stored as integer VND minor units (đồng) and must be entered by the owner. One store is represented by a singleton settings row; multi-branch inventory is out of scope.

All timestamps are `timestamptz` in UTC. Money columns are nonnegative `bigint` VND. Snapshots on orders preserve the name, selected options, unit price and quantities as sold even after menu edits. Soft deletion/archive is preferred for referenced catalog data.

## Data model

| Area | Tables | Purpose |
|---|---|---|
| Identity/settings | `profiles`, `store_settings` | Owner role tied to Supabase Auth; singleton operational settings |
| Menu | `categories`, `products`, `product_variants`, `option_groups`, `options`, `product_option_groups`, `combos`, `combo_items` | Catalog, variants, modifiers and combo composition; no assumed prices |
| Customers | `customers` | Optional customer contact/profile for guest checkout and later association |
| Orders/payments | `orders`, `order_items`, `order_status_events`, `payments`, `idempotency_keys` | POS and online orders, immutable sale snapshots, lifecycle, payment attempts and replay protection |
| Tables | `dining_tables`, `table_sessions` | Open table service session; orders can link to a session, and table joins are recorded explicitly |
| Inventory | `ingredients`, `ingredient_unit_conversions`, `recipes`, `recipe_items`, `inventory_ledger`, `order_stock_reservations` | Canonical-unit recipes, stock reservation, consumption and append-only movement history |
| Promotions/finance/audit | `promotions`, `promotion_redemptions`, `expenses`, `audit_logs` | Discount rules/redemption snapshots, expense reporting and security-restricted audit trail |

`orders.channel` distinguishes `online` and `pos`; `fulfillment_type` distinguishes pickup, delivery and dine-in. Guest orders have nullable `customer_id`, a guest contact snapshot and a high-entropy public tracking token hash. Do not expose sequential order IDs or raw tracking secrets publicly. POS orders may have no customer. Online and POS orders share lines, payments and status history.

Combos store components in `combo_items`. Order snapshots capture chosen combo contents and modifiers. Recipe rows associate a sellable variant or combo component with ingredient quantities in a canonical unit; conversion is explicit and validated before use. After the owner selects when sale consumption occurs, a single transaction must record a negative ledger movement per recipe ingredient, keyed to the order item, so retries cannot consume stock twice. Voids/reversals append compensating movements; ledger history is never edited or deleted.

## Relationships and invariants

- `profiles.id` references `auth.users.id`; a partial unique index permits at most one owner profile. Provision the owner out-of-band; never let a public signup choose a role.
- `store_settings` permits at most one row (`id = 1`); provision that row before enabling operations. Prices are required on sellable catalog entries before they can be ordered; there are no defaults for prices.
- Product variant, option and combo prices are nonnegative integer VND. Option group min/max selection bounds are checked. Combo components and order quantities must be positive.
- Order subtotal, discount, tax and total are checked nonnegative; total is derived and validated within the authoritative order transaction. Currency is `VND` only in this baseline.
- At most one open session per dining table; only one active session may be referenced by a dine-in order. A joined session can reference multiple tables through an explicit session-table relation (included in migration).
- Payment attempts are separate from order state. The order/payment transaction must enforce captured amounts against amount due, with explicit refund/overpayment handling. Provider references and event identifiers are unique when present.
- Ledger quantity is signed; a unique idempotency key prevents duplicate retries. Available stock is the sum of ledger deltas; never keep a separately writable stock balance.
- Audit and state events are append-only. All state transitions write a timestamped event in the same transaction as the state update.

## State machines

Order: `draft -> placed -> accepted -> preparing -> ready -> completed`; valid cancellation paths are `draft|placed|accepted|preparing -> cancelled`. `ready -> completed` is fulfillment. Invalid or terminal transitions are rejected. A late payment does not silently reopen a cancelled order; an explicit reconciliation/refund action is required.

Payment: `pending -> authorized -> captured`; `pending|authorized -> failed|cancelled`; `captured -> partially_refunded -> refunded`. Payment state does not define fulfillment state. Cash is recorded as a captured payment by the POS transaction.

Table session: `open -> closing -> closed`; `open -> cancelled` for an abandoned session. Reopening creates a new session. Merge/split operations add/remove session-table links and are audited; they do not rewrite historical order table attribution.

Inventory movements: append-only `receipt`, `sale_consumption`, `waste`, `adjustment`, `return`, `reversal`. Corrections are compensating rows referencing the original movement.

## Financial reporting definitions

- Gross sales: sum of completed order item extended prices before discounts, excluding cancelled orders and excluding tax collected for government.
- Discounts: explicit order-level and item-level discount snapshots; report separately.
- Net sales: gross sales minus discounts, excluding tax and tips. Report by order completion date, not payment-attempt date.
- Cash collected: successful captured cash payments minus successful cash refunds in the selected period. Other tender types are reported separately.
- COGS: sum of sale-consumption ingredient quantities multiplied by the effective unit cost captured on each ledger movement. Recipe cost changes do not restate historical COGS.
- Gross profit: net sales minus COGS. Operating profit additionally subtracts recorded expenses; it is not net income unless all expense/tax obligations are entered.
- Refunds, taxes, tips, discounts, expenses and failed payments are separately reported; do not count payment retries twice. Reports should specify business date/time zone from settings.

## Idempotency, audit and transaction boundaries

Every client-submitted order creation carries an idempotency key scoped to an operation and caller; persist a request hash and the resulting order ID. Same key + same request returns the original result; same key + different request fails. Use unique constraints, not check-then-insert alone. Provider webhooks are deduplicated by provider + event ID. Stock posting, order transition, payment capture record, status event and audit event belong in one transaction where they form one business action.

RPC/server transaction boundaries:

1. `place_online_order`: local implementation validates active catalog and option bounds, recalculates prices, uses a hashed idempotency key, snapshots lines, reserves stock, writes a pending payment, order and initial event atomically. It accepts guest contact data but never a client-supplied authoritative total. The tokenized tracking RPC returns only minimal order status.
2. `create_pos_order`: local implementation enforces Owner authorization, computes catalog price, validates an optional open dine-in session, reserves stock and creates order/payment/event/audit rows atomically. POS cash is captured by the Owner-operated POS request; transfer stays pending.
3. `transition_order`: owner-only RPC enforces the transition graph. Accepting consumes reserved recipe stock at the chosen `accepted` point; cancelling an accepted/preparing order writes a compensating ledger reversal atomically.
4. `transition_payment`: implemented owner-only RPC for allowed payment state changes and refund bounds. Online bank transfers stay pending until the Owner checks the incoming funds and confirms them; the transition writes an audit log. No provider webhook is used.
5. `transition_table_session`, `open_table_session`, `merge_table_sessions`, `split_table_from_session`, `move_table_between_sessions`: local Owner-only lifecycle functions. Mutations refuse unsafe session states/unsettled orders and are audited.
6. `post_inventory_movement`: local owner-only, append-only, idempotent RPC. `ingredient_unit_conversions` normalizes quantity and cost to the ingredient base unit. Stock consumption uses effective recipes and a weighted-average cost derived from the canonical ledger.

The migrations provide constrained tables, RLS, reservations, and owner-only operations in the local repository. Direct client inserts/updates for orders, order items, payments, idempotency keys, table sessions, inventory ledger, order events, promotion redemptions and audit logs are intentionally denied. Public views expose the configured store name/address, enabled bank-transfer details, and only active unoccupied tables; private settings remain Owner-only. Bank settings start empty and transfer is disabled by default. Owner-only `save_bank_transfer_settings` stores the verified QR payload and logs an audit event; saving or changing the account disables transfer until explicitly re-enabled. New transfer orders snapshot the enabled payment instructions; historical payments are not backfilled. QR image bytes are decoded server-side and checked for valid VietQR/NAPAS account-transfer structure, CRC, VND/country, configured bank BIN and account number before storage. The online RPC is deliberately gated by `store_settings.is_accepting_orders` and configured business hours. Both order RPCs require active recipes, canonical unit data, reconciled inventory costs and available stock before an order can be placed; combo ingredient demand expands through fixed component variants and their active recipes. There are no seeded recipes or opening-stock balances. Pricing is always resolved from current active catalog rows; no client-supplied total is authoritative. Do not grant public table writes as a shortcut.

## RLS matrix

| Role | Read | Write |
|---|---|---|
| anon | Active public catalog and store display settings only (policies are deny-by-default in this baseline) | No table writes; checkout only through a reviewed, rate-limited RPC when implemented |
| authenticated non-owner | Public active catalog only | No business table writes |
| owner (`profiles.role = owner`) | All operational tables | Catalog and operational writes subject to constraints; append-only tables only through trusted RPCs |
| service role | Supabase bypass-RLS role | Server only; never expose in browser or commit credentials |

RLS is enabled on every application table. `is_store_owner()` is a `SECURITY DEFINER` helper with a fixed search path and minimal grants, avoiding profile-policy recursion. SQL tests verify anonymous and ordinary authenticated denial and owner access. Functions that mutate data must independently authorize, validate inputs and avoid dynamic SQL.

## Indexes

Unique indexes enforce idempotency, provider event/reference uniqueness, one open table session, and one-time stock consumption. Foreign keys are indexed for order, customer, catalog, table, recipe, ingredient and audit lookups. Partial indexes cover active catalog, open orders/sessions and pending payments. Time-range reports use indexes on order completion/creation, payment capture and ledger/expense occurrence timestamps.

## Deliberately unresolved

No tax rules, service fee, delivery service, payment provider, address, ingredient quantities, unit conversions, cancellation policy, or recipe data were supplied. The owner supplied the confirmed menu prices, phone 0373000300 and hours 10:00–23:00; the seed records those values and leaves online order acceptance off. The local workflow chooses stock reservation at placement and consumption at `accepted`. Before enabling checkout, configure recipes/costs and review tax/discount rounding and reservation cleanup.

The current project does specify opening hours (10:00–23:00) and phone (0373000300); the seed persists those values and starts online ordering disabled. No address, ingredient quantities, recipes, conversion factors, opening stock, option prices, or combo contents were supplied. Menu rows for products with unconfirmed prices remain inactive and have no priced variants; the combo remains inactive until its composition and recipe are configured. Hosted migration status and runtime RPC/RLS behavior must be verified by the runbook; they have not been changed from this repository.

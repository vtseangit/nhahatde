# Production launch checklist

This checklist prepares a controlled launch; it does not deploy, migrate, or configure hosted services by itself. The current source branch is `main`. Keep online ordering disabled until the Owner has configured and confirmed store contact, hours, active menu and prices. BASIC sellability does not require recipes or ingredient opening balances. Bank transfer remains hidden until its receiving account and QR are verified.

## 1. Inputs to collect securely

- Confirm the Supabase project reference and project name from its Dashboard. The deployment runbook contains the previously recorded candidate reference; verify it in the intended account before any hosted action.
- Confirm the Vercel team/account, the two project names, the production domains and who controls their DNS.
- Create or identify the Owner Auth account and confirm the Owner can complete MFA/recovery setup. Never send passwords, recovery codes, or API keys in chat or commit them.
- Supply verified store details, catalog prices, recipes, conversions, opening inventory and costs. Supply real bank account and QR details only if bank transfer should be enabled.
- Confirm the backup/PITR restore point and who is authorized to restore it.

## 2. Supabase preflight and apply

1. Verify the selected project reference, name and region in the Dashboard. Stop if they differ from the approved target.
2. Confirm a recent backup/PITR restore point and record its timestamp. Verify the recovery procedure before applying schema changes.
3. Run the read-only preflight and inspect migration history using `docs/supabase-deployment-runbook.md`. If any application tables exist, history is missing, or state is ambiguous, do not replay the initial migration; compare hosted schema and prepare a reviewed forward migration.
4. For a confirmed empty project only, use the complete, reviewed local migration list in exact filename order. Production is not empty. The latest observed Production ledger row is `20261212000700`; migration `20261212000800_storefront_table_balance.sql` was applied by SQL Editor on 2026-12-12 and is not necessarily recorded in the ledger. Reconcile the complete history and schema before any later `db push`; do not replay 008. The project had no backup/PITR point verified at that time. Do not replay initial migrations or run pgTAP against hosted production.
5. Verify required tables, RPC signatures, grants, RLS policies and public storefront view with the runbook queries. Reload PostgREST only after these checks pass.
6. Create/invite the Owner through Supabase Auth. Provision the profile role only through the approved server-side/Dashboard process in `docs/owner-auth-setup.md`; verify a non-owner cannot access operational data.
7. Confirm `payment-qr` is public only for displaying the validated QR. Confirm image MIME allowlist, 2 MB limit, and Owner-only write policies. Start with no bank settings row; do not enable transfers until the Owner supplies a real account and a matching validated QR.

## 3. Vercel configuration

Create one Vercel project for each app from the same repository:

| Project | Root Directory | Build command | Production environment variables |
| --- | --- | --- | --- |
| Customer | `apps/customer` | `pnpm build` | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` |
| Admin | `apps/admin` | `pnpm build` | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` |

Use the repository's pnpm 11.25.0 package manager and lockfile. Enable Vercel's monorepo/root-directory support so both apps resolve `packages/shared` and the root `pnpm-lock.yaml`. Add only the approved production domains after DNS ownership is confirmed. Put values into Vercel's project environment settings; never add `.env.local`, production credentials, or `service_role` keys to Git. No service-role key is needed by either app.

Before deployment, verify the production environment values point to the approved Supabase project. Deploy a preview first if available and check Customer and Admin routes; promote only after preview review. Keep production ordering disabled during initial deployment.

## 4. Smoke test after approval

Use a staging project and non-financial test data where available. Production smoke tests must use the approved domain and Owner account; do not make an actual transfer without the account holder's explicit go-ahead.

- **Cash / guest:** confirm the public catalog loads; submit one approved test order; verify server-calculated total, one order on retry, guest tracking requires both order number and secret token, and no customer can read another order.
- **Cash / Owner POS:** create one test POS order; verify payment is captured only through the Owner RPC; accept it and confirm one inventory consumption; cancel an accepted test order and verify one reversal.
- **Bank transfer / disabled default:** with no bank settings, confirm checkout offers cash only.
- **Bank transfer / configured staging:** upload a synthetic fixture QR and verify a matching static VietQR is accepted while wrong account/BIN, invalid CRC, dynamic/fixed-amount, and non-QR images are rejected. Confirm checkout displays the configured account and exact order total; order/payment stay pending. Confirm retries are idempotent and changing settings invalidates a stale checkout.
- **Manual reconciliation:** in staging, Owner confirms a pending transfer only after a test deposit is visible in the test account; confirm the audit entry records the action and no customer action can mark payment paid.
- **Operations:** check Admin loading/error/empty states, mobile-width Customer and Admin layouts, settings persistence, and that online orders remain off until recipes, costs and stock are verified.

Do not claim launch completion until production deployment, domain/TLS, Owner access, approved smoke tests, and manual payment reconciliation have all been verified.

## 5. Rollback and stop conditions

- Stop on project-reference mismatch, unclear migration history, a failed migration, unexpected grants/policies, failed backup readiness, or an environment variable pointing to another project.
- Before a migration commits, stop and inspect the failing statement. After commit, use a reviewed forward migration; do not drop live order or inventory history to roll back.
- If a release is defective, disable online ordering in Admin and use Vercel's prior deployment rollback. Preserve Supabase data and audit history. Restore a database backup only under the Owner's recovery procedure after assessing writes since that backup.
- The code has no bank payment provider/webhook; a transfer is never automatically confirmed.

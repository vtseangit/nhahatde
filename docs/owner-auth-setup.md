# Supabase Owner authentication setup

This application has one privileged store owner. No public signup, owner registration form, or user-selected role is supported. The database migration defaults new profiles to `customer`, and only a trusted operator may provision the owner profile.

## Provision the owner

1. In the Supabase Dashboard, create/invite the owner's Auth user with a verified email and MFA enabled where available. Do not change project-wide Auth settings as part of local development.
2. After applying reviewed migrations in a controlled environment, use the Dashboard SQL editor or an authorized server-side administrative process to insert that user's UUID into `public.profiles` with `role = 'owner'`. Never put a service-role key in either Next.js app or browser environment.
3. Confirm the owner can access the admin app and a normal authenticated account cannot read operational tables. Keep owner account recovery and MFA recovery codes outside this repository.

Example provisioning statement (replace the placeholder with the Auth user's UUID; do not commit the real value):

```sql
insert into public.profiles (id, display_name, role)
values ('00000000-0000-0000-0000-000000000000', 'Store owner', 'owner');
```

Do not enable email signup for customers until a customer identity/profile flow is designed. Guest orders are intended to use a server-validated checkout endpoint and do not require an Auth account. Do not make `profiles.role` writable by users. The policy helper derives owner status from the database profile, not user metadata or client claims.

## SSR implementation boundary

The shared package provides browser/server Supabase clients and a server-only `getStoreOwner()` guard. It calls `auth.getUser()` to verify the session, then reads the caller's `profiles.role` under RLS. It returns `null` for unauthenticated/non-owner users. This guard is not yet attached to routes or actions, so neither app's current behavior changes. Before adding protected admin pages, add a server-side session refresh proxy and invoke the guard in every data access/action boundary; UI hiding alone is not authorization. Do not add redirects until the admin route structure and owner login UX are ready. Do not enable this scaffold against the hosted project as part of schema authoring.

The current migration does not add a guest checkout RPC, payment-provider webhook, password reset flow, or Auth configuration changes. These need separate reviewed implementations.

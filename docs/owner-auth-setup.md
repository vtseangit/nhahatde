# Supabase Owner authentication setup

This application has one privileged store owner. No public signup, owner registration form, or user-selected role is supported. The database migration defaults new profiles to `customer`, and only a trusted operator may provision the owner profile.

## Provision the owner

1. In the Supabase Dashboard, create/invite the owner's Auth user with a verified email and MFA enabled where available. Do not change project-wide Auth settings as part of local development.
2. After applying reviewed migrations in a controlled environment, use the Dashboard SQL editor or an authorized server-side administrative process to insert that user's UUID into `public.profiles` with `role = 'owner'`. Never put a service-role key in either Next.js app or browser environment.
3. Confirm the owner can access the admin app and a normal authenticated account cannot read operational tables. Keep owner account recovery and MFA recovery codes outside this repository.

Guarded provisioning block (replace the placeholder with the verified Auth user's UUID; run only in SQL Editor for the intended Production project after confirming no other Owner exists; do not commit the real value):

```sql
do $$
declare
  v_owner_id uuid := '00000000-0000-0000-0000-000000000000';
begin
  if not exists (
    select 1 from auth.users
    where id=v_owner_id and email_confirmed_at is not null
      and deleted_at is null and (banned_until is null or banned_until < now())
  ) then
    raise exception 'verified, active Auth user not found';
  end if;
  if exists (select 1 from public.profiles where role='owner' and id<>v_owner_id) then
    raise exception 'a different Owner profile already exists';
  end if;
  if exists (select 1 from public.profiles where id=v_owner_id and role<>'owner') then
    raise exception 'Auth user already has a non-owner profile; inspect before changing it';
  end if;
  insert into public.profiles (id, display_name, role)
  values (v_owner_id, null, 'owner')
  on conflict (id) do nothing;
end $$;
```

Do not enable email signup for customers until a customer identity/profile flow is designed. Guest orders are intended to use a server-validated checkout endpoint and do not require an Auth account. Do not make `profiles.role` writable by users. The policy helper derives owner status from the database profile, not user metadata or client claims.

## SSR implementation boundary

The shared package provides browser/server Supabase clients and a server-only Owner guard. Admin has an existing-user password login, a Next.js session-refresh proxy, protected Owner routes and server actions that re-check the database-backed `profiles.role`. The guard calls `auth.getUser()` and then reads the caller's profile under RLS; UI hiding alone is not authorization. The database functions independently verify Owner status. No public signup is supported.

The local workflow migration adds guest checkout and tracking RPCs, but the hosted schema must be verified/applied by the project owner before they can be used. It does not add a payment-provider webhook, password reset flow, or hosted Auth configuration changes. See `docs/supabase-deployment-runbook.md`.

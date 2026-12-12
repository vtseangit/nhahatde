-- Server-only PIN verifier for owner-authorized Admin invitations.
-- The application stores only a salted scrypt hash, never the clear PIN.
create table if not exists public.admin_security_settings (
  id smallint primary key default 1 check (id = 1),
  pin_salt text not null,
  pin_hash text not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.admin_security_settings enable row level security;
revoke all on public.admin_security_settings from public, anon, authenticated;
grant all on public.admin_security_settings to service_role;

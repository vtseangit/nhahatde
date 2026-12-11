begin;

-- Order writes must go through the SECURITY DEFINER RPCs, which enforce the
-- Owner check, pricing, idempotency and the order state machine. Keep SELECT
-- grants intact so Owner reads continue to be governed by the existing RLS.
revoke insert, update, delete on table public.orders from anon, authenticated;

-- Supabase deployments can have broad table grants to PUBLIC. Remove those
-- only when they are present on this table; do not alter default privileges or
-- grants on other relations.
do $$
begin
  if exists (
    select 1
    from pg_catalog.pg_class c
    cross join lateral pg_catalog.aclexplode(
      coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))
    ) acl
    where c.oid = 'public.orders'::regclass
      and acl.grantee = 0
      and acl.privilege_type in ('INSERT', 'UPDATE', 'DELETE')
  ) then
    execute 'revoke insert, update, delete on table public.orders from public';
  end if;
end
$$;

-- Column-level INSERT/UPDATE grants are independent of table-level grants.
-- Remove only such grants on orders for API roles and PUBLIC, if any exist.
do $$
declare
  v_column_grant record;
  v_grantee_sql text;
begin
  for v_column_grant in
    select distinct a.attname, acl.privilege_type, acl.grantee,
      r.rolname
    from pg_catalog.pg_attribute a
    cross join lateral pg_catalog.aclexplode(a.attacl) acl
    left join pg_catalog.pg_roles r on r.oid = acl.grantee
    where a.attrelid = 'public.orders'::regclass
      and a.attnum > 0
      and not a.attisdropped
      and acl.privilege_type in ('INSERT', 'UPDATE')
      and (
        acl.grantee = 0
        or r.rolname in ('anon', 'authenticated')
      )
  loop
    v_grantee_sql := case
      when v_column_grant.grantee = 0 then 'PUBLIC'
      else pg_catalog.quote_ident(v_column_grant.rolname)
    end;
    execute pg_catalog.format(
      'revoke %s (%I) on table public.orders from %s',
      v_column_grant.privilege_type,
      v_column_grant.attname,
      v_grantee_sql
    );
  end loop;
end
$$;

commit;

begin;
select plan(53);

select has_table('public','orders','orders table exists');
select has_table('public','inventory_ledger','inventory ledger exists');
select has_table('public','table_sessions','table sessions exist');
select has_table('public','bank_transfer_settings','bank transfer settings table exists');
select is((select count(*)::integer from public.bank_transfer_settings),0,'bank transfer settings start empty');
select ok((select public from storage.buckets where id='payment-qr'),'payment QR bucket is public-read');
select ok((select file_size_limit=2097152 and allowed_mime_types @> array['image/png','image/jpeg','image/webp'] from storage.buckets where id='payment-qr'),'payment QR storage enforces a 2 MB image-type allowlist');
select is((select count(*)::integer from pg_catalog.pg_policies where schemaname='storage' and tablename='objects' and policyname in ('payment_qr_owner_select','payment_qr_owner_insert','payment_qr_owner_update','payment_qr_owner_delete')),4,'QR storage mutations are restricted by Owner-only policies');
select ok(
  not has_table_privilege('authenticated','public.orders','INSERT')
  and not has_any_column_privilege('authenticated','public.orders','INSERT')
  and not has_table_privilege('authenticated','public.orders','UPDATE')
  and not has_any_column_privilege('authenticated','public.orders','UPDATE')
  and not has_table_privilege('authenticated','public.orders','DELETE'),
  'authenticated has no effective DML privileges on orders'
);
select ok(
  not has_table_privilege('anon','public.orders','INSERT')
  and not has_any_column_privilege('anon','public.orders','INSERT')
  and not has_table_privilege('anon','public.orders','UPDATE')
  and not has_any_column_privilege('anon','public.orders','UPDATE')
  and not has_table_privilege('anon','public.orders','DELETE'),
  'anon has no effective DML privileges on orders'
);
select ok(
  not exists (
    select 1
    from pg_catalog.pg_class c
    cross join lateral pg_catalog.aclexplode(
      coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))
    ) acl
    where c.oid = 'public.orders'::regclass
      and acl.grantee = 0
      and acl.privilege_type in ('INSERT','UPDATE','DELETE')
  )
  and not exists (
    select 1
    from pg_catalog.pg_attribute a
    cross join lateral pg_catalog.aclexplode(a.attacl) acl
    where a.attrelid = 'public.orders'::regclass
      and a.attnum > 0 and not a.attisdropped
      and acl.grantee = 0
      and acl.privilege_type in ('INSERT','UPDATE')
  ),
  'PUBLIC has no table or column DML grants on orders'
);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at)
values
 ('00000000-0000-0000-0000-000000000101','authenticated','authenticated','rls-owner@example.invalid','',now(),now(),now()),
 ('00000000-0000-0000-0000-000000000102','authenticated','authenticated','rls-customer@example.invalid','',now(),now(),now()),
 ('00000000-0000-0000-0000-000000000103','authenticated','authenticated','second-owner@example.invalid','',now(),now(),now());
insert into public.profiles(id,role) values
 ('00000000-0000-0000-0000-000000000101','owner'),
 ('00000000-0000-0000-0000-000000000102','customer');
insert into public.categories(id,name,slug,is_active) values
 ('00000000-0000-0000-0000-000000000201','Public category','public-category',true);
insert into public.orders(id,channel,fulfillment,status,subtotal_vnd,total_vnd) values
 ('00000000-0000-0000-0000-000000000301','pos','pickup','placed',10000,10000);
insert into public.payments(id,order_id,method,status,amount_vnd) values
 ('00000000-0000-0000-0000-000000000401','00000000-0000-0000-0000-000000000301','cash','pending',10000);
insert into public.table_sessions(id,status) values ('00000000-0000-0000-0000-000000000501','open');
insert into public.ingredients(id,name,base_unit) values ('00000000-0000-0000-0000-000000000601','Test ingredient','g');

set local role anon;
select ok(not has_table_privilege('anon','public.orders','SELECT'),'anonymous cannot read orders');
select is((select count(*)::integer from public.categories where slug='public-category'),1,'anonymous can read active catalog');
select is((select store_name from public.storefront_settings limit 1),'NHÀ HẠT DẺ','anonymous can read the public store name');
select is((select count(*)::integer from public.storefront_bank_transfer),0,'anonymous sees no bank details before Owner configuration');
select throws_ok($$select account_number from public.bank_transfer_settings$$,'42501',null,'anonymous cannot read private bank settings');
select throws_ok($$select public.save_bank_transfer_settings('Bank','970436','1234','Holder','payment/00000000-0000-0000-0000-000000000007.png',repeat('x',60))$$,'42501',null,'anonymous cannot change bank settings');
select throws_ok($$select phone from public.store_settings$$,'42501',null,'anonymous cannot read operational store settings');
select throws_ok($$insert into public.orders(channel,fulfillment,status,subtotal_vnd,total_vnd) values('pos','pickup','draft',0,0)$$,'42501',null,'anonymous cannot create orders directly');
select throws_ok($$update public.orders set status='completed' where id='00000000-0000-0000-0000-000000000301'$$,'42501',null,'anonymous cannot update orders directly');
select throws_ok($$select public.transition_order('00000000-0000-0000-0000-000000000301','accepted')$$,'42501',null,'anonymous cannot use the transition RPC');
select throws_ok($$select public.create_pos_order('[]'::jsonb,'pickup','cash',repeat('a',32),null,null)$$,'42501',null,'anonymous cannot create a POS order');
reset role;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000102';
set local request.jwt.claim.role = 'authenticated';
set local role authenticated;
select is((select count(*)::integer from public.orders),0,'non-owner cannot read orders');
select is((select count(*)::integer from public.bank_transfer_settings),0,'non-owner cannot read private bank settings');
select throws_ok($$select public.transition_order('00000000-0000-0000-0000-000000000301','accepted')$$,'42501',null,'non-owner cannot call transition RPC');
select throws_ok($$select public.set_bank_transfer_enabled(true)$$,'42501',null,'non-owner cannot enable bank transfers');
select throws_ok($$update public.orders set status='completed' where id='00000000-0000-0000-0000-000000000301'$$,'42501',null,'customer cannot update orders directly');
select lives_ok($$update public.profiles set role='owner' where id=auth.uid()$$,'customer profile role update is blocked by RLS');
select is((select role from public.profiles where id=auth.uid()),'customer','customer cannot self-promote to Owner');
reset role;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000101';
set local request.jwt.claim.role = 'authenticated';
set local role authenticated;
select is((select count(*)::integer from public.orders),1,'owner can read orders');
select throws_ok($$insert into public.profiles(id,role) values('00000000-0000-0000-0000-000000000103','owner')$$,'23505',null,'unique index prevents a second Owner profile');
select throws_ok($$update public.orders set status='completed' where id='00000000-0000-0000-0000-000000000301'$$,'42501',null,'owner cannot bypass transition RPC');
select is((select status::text from public.orders where id='00000000-0000-0000-0000-000000000301'),'placed','denied direct update leaves order status unchanged');
select is((select status::text from public.transition_order('00000000-0000-0000-0000-000000000301','accepted')), 'accepted','owner can transition valid order');
select throws_ok($$select public.transition_order('00000000-0000-0000-0000-000000000301','completed')$$,'22023',null,'invalid transition is rejected');
select is((select status::text from public.transition_payment('00000000-0000-0000-0000-000000000401','captured')), 'captured','owner can capture a pending payment');
select is((select count(*)::integer from public.audit_logs where action='payment.transition' and entity_id='00000000-0000-0000-0000-000000000401'),1,'manual payment confirmation writes an audit event');
select throws_ok($$select public.transition_payment('00000000-0000-0000-0000-000000000401','pending')$$,'22023',null,'invalid payment transition is rejected');
select is((select status::text from public.transition_table_session('00000000-0000-0000-0000-000000000501','closing')), 'closing','owner can begin closing a table session');
select is((select status::text from public.transition_table_session('00000000-0000-0000-0000-000000000501','closed')), 'closed','owner can close a table session');
select is((select id::text from public.post_inventory_movement('00000000-0000-0000-0000-000000000601','receipt',100,'g',100,'test','receipt-1','inventory-test-key')),(select id::text from public.post_inventory_movement('00000000-0000-0000-0000-000000000601','receipt',100,'g',100,'test','receipt-1','inventory-test-key')),'inventory retry returns original movement');
select is((select count(*)::integer from public.inventory_ledger where idempotency_key='inventory-test-key'),1,'inventory posting is idempotent');
select ok(
  (select count(*)=3
    and coalesce(bool_and(p.prosecdef),false)
    and coalesce(bool_and(p.proconfig @> array['search_path=""']),false)
    and coalesce(bool_and(pg_catalog.has_table_privilege(pg_catalog.pg_get_userbyid(p.proowner),'public.orders','UPDATE')),false)
   from pg_catalog.pg_proc p
   where p.oid in (
     'public.transition_order(uuid,public.order_status,text)'::regprocedure,
     'public.create_pos_order(jsonb,public.fulfillment_type,public.payment_method,text,uuid,text)'::regprocedure,
     'public.place_online_order(jsonb,public.fulfillment_type,text,text,text,public.payment_method,text,text,uuid,text)'::regprocedure
   )
  ),
  'order-writing RPCs remain SECURITY DEFINER with safe search_path and owner DML access'
);
select ok(has_function_privilege('authenticated','public.transition_order(uuid,public.order_status,text)','EXECUTE'),'authenticated can execute transition_order');
select ok(has_function_privilege('authenticated','public.create_pos_order(jsonb,public.fulfillment_type,public.payment_method,text,uuid,text)','EXECUTE'),'authenticated can execute create_pos_order');
select ok(has_function_privilege('anon','public.place_online_order(jsonb,public.fulfillment_type,text,text,text,public.payment_method,text,text,uuid,text)','EXECUTE'),'anon can execute place_online_order');
select ok(has_function_privilege('authenticated','public.place_online_order(jsonb,public.fulfillment_type,text,text,text,public.payment_method,text,text,uuid,text)','EXECUTE'),'authenticated can execute place_online_order');
select is(to_regprocedure('public.place_online_order(jsonb,public.fulfillment_type,text,text,text,public.payment_method,text,text,uuid,uuid)')::text,null::text,'legacy table-id order RPC signature is removed');
select ok(not has_function_privilege('anon','public.rotate_table_qr(uuid)','EXECUTE') and not has_function_privilege('anon','public.revoke_table_qr(uuid)','EXECUTE'),'anonymous role cannot rotate or revoke table QR');
select ok(has_function_privilege('authenticated','public.rotate_table_qr(uuid)','EXECUTE') and has_function_privilege('authenticated','public.revoke_table_qr(uuid)','EXECUTE'),'authenticated can call QR RPCs which enforce Owner role internally');
select ok(
  not exists (
    select 1 from pg_catalog.pg_proc p
    cross join lateral pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl
    where p.oid='public.transition_order(uuid,public.order_status,text)'::regprocedure
      and acl.privilege_type='EXECUTE'
      and acl.grantee in (0,(select oid from pg_catalog.pg_roles where rolname='anon'))
  ),
  'transition_order has no PUBLIC or direct anon EXECUTE grant'
);
select ok(
  not exists (
    select 1 from pg_catalog.pg_proc p
    cross join lateral pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl
    where p.oid='public.create_pos_order(jsonb,public.fulfillment_type,public.payment_method,text,uuid,text)'::regprocedure
      and acl.privilege_type='EXECUTE'
      and acl.grantee in (0,(select oid from pg_catalog.pg_roles where rolname='anon'))
  ),
  'create_pos_order has no PUBLIC or direct anon EXECUTE grant'
);
select ok(
  not exists (
    select 1 from pg_catalog.pg_proc p
    cross join lateral pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl
    where p.oid in (
      'public.transition_payment(uuid,public.payment_status,bigint,text)'::regprocedure,
      'public.transition_table_session(uuid,public.session_status,text)'::regprocedure,
      'public.post_inventory_movement(uuid,public.inventory_movement_type,numeric,text,bigint,text,text,text,uuid,text)'::regprocedure,
      'public.open_table_session(uuid[],text)'::regprocedure,
      'public.merge_table_sessions(uuid,uuid,text)'::regprocedure,
      'public.split_table_from_session(uuid,uuid,text)'::regprocedure,
      'public.move_table_between_sessions(uuid,uuid,uuid,text)'::regprocedure,
      'public.save_product_recipe(uuid,jsonb)'::regprocedure
    )
      and acl.privilege_type='EXECUTE'
      and acl.grantee in (0,(select oid from pg_catalog.pg_roles where rolname='anon'))
  ),
  'Owner payment, inventory and table RPCs have no PUBLIC or direct anon EXECUTE grant'
);
reset role;

select * from finish();
rollback;

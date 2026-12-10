begin;
select plan(20);

select has_table('public','orders','orders table exists');
select has_table('public','inventory_ledger','inventory ledger exists');
select has_table('public','table_sessions','table sessions exist');

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at)
values
 ('00000000-0000-0000-0000-000000000101','authenticated','authenticated','rls-owner@example.invalid','',now(),now(),now()),
 ('00000000-0000-0000-0000-000000000102','authenticated','authenticated','rls-customer@example.invalid','',now(),now(),now());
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
select is((select count(*)::integer from public.orders),0,'anonymous cannot read orders');
select is((select count(*)::integer from public.categories where slug='public-category'),1,'anonymous can read active catalog');
select is((select store_name from public.storefront_settings limit 1),'NHÀ HẠT DẺ','anonymous can read the public store name');
select throws_ok($$select phone from public.store_settings$$,'42501',null,'anonymous cannot read operational store settings');
select throws_ok($$insert into public.orders(channel,fulfillment,status,subtotal_vnd,total_vnd) values('pos','pickup','draft',0,0)$$,'42501',null,'anonymous cannot create orders directly');
reset role;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000102';
set local request.jwt.claim.role = 'authenticated';
set local role authenticated;
select is((select count(*)::integer from public.orders),0,'non-owner cannot read orders');
select throws_ok($$select public.transition_order('00000000-0000-0000-0000-000000000301','accepted')$$,'42501',null,'non-owner cannot call transition RPC');
reset role;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000101';
set local request.jwt.claim.role = 'authenticated';
set local role authenticated;
select is((select count(*)::integer from public.orders),1,'owner can read orders');
select throws_ok($$update public.orders set status='completed' where id='00000000-0000-0000-0000-000000000301'$$,'42501',null,'owner cannot bypass transition RPC');
select is((select status::text from public.transition_order('00000000-0000-0000-0000-000000000301','accepted')), 'accepted','owner can transition valid order');
select throws_ok($$select public.transition_order('00000000-0000-0000-0000-000000000301','completed')$$,'22023',null,'invalid transition is rejected');
select is((select status::text from public.transition_payment('00000000-0000-0000-0000-000000000401','captured')), 'captured','owner can capture a pending payment');
select throws_ok($$select public.transition_payment('00000000-0000-0000-0000-000000000401','pending')$$,'22023',null,'invalid payment transition is rejected');
select is((select status::text from public.transition_table_session('00000000-0000-0000-0000-000000000501','closing')), 'closing','owner can begin closing a table session');
select is((select status::text from public.transition_table_session('00000000-0000-0000-0000-000000000501','closed')), 'closed','owner can close a table session');
select is((select id::text from public.post_inventory_movement('00000000-0000-0000-0000-000000000601','receipt',100,'g',100,'test','receipt-1','inventory-test-key')),(select id::text from public.post_inventory_movement('00000000-0000-0000-0000-000000000601','receipt',100,'g',100,'test','receipt-1','inventory-test-key')),'inventory retry returns original movement');
select is((select count(*)::integer from public.inventory_ledger where idempotency_key='inventory-test-key'),1,'inventory posting is idempotent');
reset role;

select * from finish();
rollback;

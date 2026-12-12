begin;
select plan(68);

insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at) values
 ('00000000-0000-0000-0000-000000000701','authenticated','authenticated','workflow-owner@example.invalid','',now(),now(),now()),
 ('00000000-0000-0000-0000-000000000702','authenticated','authenticated','workflow-customer@example.invalid','',now(),now(),now());
insert into public.profiles(id,role) values
 ('00000000-0000-0000-0000-000000000701','owner'),
 ('00000000-0000-0000-0000-000000000702','customer');
insert into public.categories(id,name,slug) values('00000000-0000-0000-0000-000000000711','Workflow test','workflow-test');
insert into public.products(id,category_id,name,slug,is_active) values('00000000-0000-0000-0000-000000000721','00000000-0000-0000-0000-000000000711','Test noodle','test-noodle',true);
insert into public.product_variants(id,product_id,name,price_vnd,is_active) values('00000000-0000-0000-0000-000000000731','00000000-0000-0000-0000-000000000721','Bowl',10000,true);
insert into public.product_variants(id,product_id,name,price_vnd,is_active) values('00000000-0000-0000-0000-000000000732','00000000-0000-0000-0000-000000000721','No-recipe bowl',8000,true);
insert into public.ingredients(id,name,base_unit) values('00000000-0000-0000-0000-000000000741','Workflow ingredient','g');
insert into public.recipes(id,product_variant_id,version,is_active) values('00000000-0000-0000-0000-000000000751','00000000-0000-0000-0000-000000000731',1,true);
insert into public.recipe_items(recipe_id,ingredient_id,quantity,unit) values('00000000-0000-0000-0000-000000000751','00000000-0000-0000-0000-000000000741',5,'g');
create temp table test_table_qr(token text);
grant all on test_table_qr to anon,authenticated;
insert into public.dining_tables(id,name,capacity) values
 ('00000000-0000-0000-0000-000000000761','Workflow table A',2),
 ('00000000-0000-0000-0000-000000000762','Workflow table B',2),
 ('00000000-0000-0000-0000-000000000763','Workflow table C',2),
 ('00000000-0000-0000-0000-000000000764','Workflow table D',2),
 ('00000000-0000-0000-0000-000000000765','Workflow table E',2);

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000702';
set local request.jwt.claim.role = 'authenticated';
set local role anon;
select ok(not has_table_privilege('anon','public.orders','SELECT'),'anonymous cannot read orders');
select throws_ok($$select public.create_pos_order('[]'::jsonb,'pickup','cash',repeat('a',64),null,null)$$,'42501',null,'anonymous cannot call POS RPC');
reset role;
set local role authenticated;
select is((select count(*)::integer from public.orders),0,'customer cannot read operational orders');
select throws_ok($$select public.create_pos_order('[]'::jsonb,'pickup','cash',repeat('a',64),null,null)$$,'42501',null,'customer cannot call POS RPC');
reset role;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000701';
set local role authenticated;
select lives_ok($$select public.post_inventory_movement('00000000-0000-0000-0000-000000000741','receipt',100,'g',100,'test','opening','workflow-opening-key')$$,'owner can post canonical inventory receipt');
select lives_ok($$select public.save_product_recipe('00000000-0000-0000-0000-000000000731','[{"ingredient_id":"00000000-0000-0000-0000-000000000741","quantity":5,"unit":"g"}]'::jsonb)$$,'Owner saves a validated recipe version through the RPC');
select is((select version from public.recipes where product_variant_id='00000000-0000-0000-0000-000000000731' and is_active),2,'recipe edit activates the next immutable version');
select is((public.create_pos_order('[{"variant_id":"00000000-0000-0000-0000-000000000732","quantity":1,"option_ids":[]}]'::jsonb,'pickup','cash',repeat('r',64),null,null)->>'total_vnd')::bigint,8000::bigint,'BASIC order without recipe is allowed and creates no ingredient reservation');
update public.product_variants set is_available=false where id='00000000-0000-0000-0000-000000000732';
select throws_ok($$select public.create_pos_order('[{"variant_id":"00000000-0000-0000-0000-000000000732","quantity":1,"option_ids":[]}]'::jsonb,'pickup','cash',repeat('s',64),null,null)$$,'22023',null,'Owner-marked sold-out variant is rejected by the order RPC');
update public.product_variants set is_available=true where id='00000000-0000-0000-0000-000000000732';
select is((select low_stock_threshold_base from public.ingredients where id='00000000-0000-0000-0000-000000000741'),null::numeric,'low-stock threshold starts unset');
update public.ingredients set low_stock_threshold_base=15 where id='00000000-0000-0000-0000-000000000741';
select is((select low_stock_threshold_base from public.ingredients where id='00000000-0000-0000-0000-000000000741'),15::numeric,'Owner can set an explicit canonical low-stock threshold');
select lives_ok($$select public.create_combo_draft('Workflow combo','workflow-combo','00000000-0000-0000-0000-000000000711',18000)$$,'Owner can create a hidden combo draft with an entered price');
select lives_ok($$select public.save_combo_configuration((select id from public.products where slug='workflow-combo'),18000,'[{"variant_id":"00000000-0000-0000-0000-000000000731","quantity":2}]'::jsonb,true)$$,'Owner can configure fixed combo components and publish only with a recipe');

select is((public.create_pos_order('[{"variant_id":"00000000-0000-0000-0000-000000000731","quantity":2,"option_ids":[],"unit_price_vnd":1}]'::jsonb,'pickup','cash',repeat('b',64),null,'test') ->> 'total_vnd')::bigint,20000::bigint,'POS total comes from database price, not client price');
select is((public.create_pos_order('[{"variant_id":"00000000-0000-0000-0000-000000000731","quantity":2,"option_ids":[],"unit_price_vnd":1}]'::jsonb,'pickup','cash',repeat('b',64),null,'test') ->> 'replayed')::boolean,true,'same POS idempotency request replays existing result');
select is((select count(*)::integer from public.orders where channel='pos' and total_vnd=20000),1,'idempotent POS retry creates one order');
select is((select status::text from public.payments where order_id=(select result_order_id from public.idempotency_keys where scope='pos' and actor_key='owner:00000000-0000-0000-0000-000000000701' and idempotency_key=encode(extensions.digest(convert_to(repeat('b',64),'UTF8'),'sha256'),'hex'))),'pending','cash POS payment waits for Owner confirmation');
select is((select quantity_base from public.order_stock_reservations where order_id=(select result_order_id from public.idempotency_keys where scope='pos' and actor_key='owner:00000000-0000-0000-0000-000000000701' and idempotency_key=encode(extensions.digest(convert_to(repeat('b',64),'UTF8'),'sha256'),'hex')) and ingredient_id='00000000-0000-0000-0000-000000000741'),10::numeric,'placed order reserves stock without ledger consumption');

select lives_ok($$select public.transition_order((select result_order_id from public.idempotency_keys where scope='pos' and actor_key='owner:00000000-0000-0000-0000-000000000701' and idempotency_key=encode(extensions.digest(convert_to(repeat('b',64),'UTF8'),'sha256'),'hex')),'accepted')$$,'owner accepts order and consumes reserved stock');
select is((select sum(quantity_base) from public.inventory_ledger where ingredient_id='00000000-0000-0000-0000-000000000741'),90::numeric,'stock is consumed once on accepted');
select lives_ok($$select public.transition_order((select result_order_id from public.idempotency_keys where scope='pos' and actor_key='owner:00000000-0000-0000-0000-000000000701' and idempotency_key=encode(extensions.digest(convert_to(repeat('b',64),'UTF8'),'sha256'),'hex')),'cancelled')$$,'owner cancellation reverses sale consumption');
select is((select sum(quantity_base) from public.inventory_ledger where ingredient_id='00000000-0000-0000-0000-000000000741'),100::numeric,'cancelled accepted order reverses stock once');
select throws_ok($$select public.transition_order((select result_order_id from public.idempotency_keys where scope='pos' and actor_key='owner:00000000-0000-0000-0000-000000000701' and idempotency_key=encode(extensions.digest(convert_to(repeat('b',64),'UTF8'),'sha256'),'hex')),'accepted')$$,'22023',null,'terminal order cannot be reopened');

update public.product_variants set price_vnd=12000 where id='00000000-0000-0000-0000-000000000731';
select is((public.create_pos_order('[{"variant_id":"00000000-0000-0000-0000-000000000731","quantity":1,"option_ids":[]}]'::jsonb,'pickup','bank_transfer',repeat('c',64),null,null) ->> 'total_vnd')::bigint,12000::bigint,'order uses current database price at placement');
select is((select status::text from public.payments where order_id=(select result_order_id from public.idempotency_keys where scope='pos' and actor_key='owner:00000000-0000-0000-0000-000000000701' and idempotency_key=encode(extensions.digest(convert_to(repeat('c',64),'UTF8'),'sha256'),'hex'))),'pending','bank transfer is not auto-confirmed');
select throws_ok($$select public.create_pos_order('[{"variant_id":"00000000-0000-0000-0000-000000000731","quantity":20,"option_ids":[]}]'::jsonb,'pickup','cash',repeat('d',64),null,null)$$,'23514',null,'second request cannot reserve unavailable stock');

update public.store_settings set is_accepting_orders=true,business_hours_start='00:00',business_hours_end='23:59:59' where id=1;
select throws_ok($$select public.place_online_order('[]'::jsonb,'pickup','Guest','0373000000',null,'bank_transfer',repeat('q',64),null)$$,'22023',null,'online bank transfer is rejected until an Owner configures a receiving account');
select lives_ok($$select public.save_bank_transfer_settings('Test Bank','970436','123456789','TEST OWNER','payment/00000000-0000-0000-0000-000000000007.png',repeat('x',60))$$,'Owner can configure the bank account and verified QR payload');
select throws_ok($$select public.place_online_order('[{"variant_id":"00000000-0000-0000-0000-000000000731","quantity":1,"option_ids":[]}]'::jsonb,'pickup','Guest','0373000000',null,'bank_transfer',repeat('w',64),null,(select config_version from public.bank_transfer_settings where id=1))$$,'22023',null,'new transfer order is rejected while disabled');
select lives_ok($$select public.set_bank_transfer_enabled(true)$$,'Owner can enable a configured transfer account');
select throws_ok($$select public.place_online_order('[{"variant_id":"00000000-0000-0000-0000-000000000731","quantity":1,"option_ids":[]}]'::jsonb,'pickup','Guest','0373000000',null,'bank_transfer',repeat('r',64),null,'00000000-0000-0000-0000-000000000000'::uuid)$$,'22023',null,'stale checkout cannot create a transfer order after account settings change');
select is((public.place_online_order('[{"variant_id":"00000000-0000-0000-0000-000000000731","quantity":1,"option_ids":[]}]'::jsonb,'pickup','Guest','0373000000',null,'bank_transfer',repeat('e',64),null,(select config_version from public.bank_transfer_settings where id=1)) ->> 'status'),'placed','online guest order is created with current bank settings');
select is((select status::text from public.payments where order_id=(select result_order_id from public.idempotency_keys where scope='online' and actor_key='guest:'||encode(extensions.digest(convert_to('0373000000','UTF8'),'sha256'),'hex') and idempotency_key=encode(extensions.digest(convert_to(repeat('e',64),'UTF8'),'sha256'),'hex'))),'pending','guest transfer remains pending');
select is((select bank_transfer_snapshot->>'account_number' from public.payments where order_id=(select result_order_id from public.idempotency_keys where scope='online' and actor_key='guest:'||encode(extensions.digest(convert_to('0373000000','UTF8'),'sha256'),'hex') and idempotency_key=encode(extensions.digest(convert_to(repeat('e',64),'UTF8'),'sha256'),'hex'))),'123456789','transfer payment stores the recipient snapshot at order creation');
insert into pg_temp.test_table_qr(token) select public.rotate_table_qr('00000000-0000-0000-0000-000000000765');
select is((select octet_length(qr_token_hash) from public.dining_tables where id='00000000-0000-0000-0000-000000000765'),32,'only a SHA-256 table QR hash is stored');
select is((select qr_token_hash=extensions.digest(convert_to((select token from pg_temp.test_table_qr limit 1),'UTF8'),'sha256') from public.dining_tables where id='00000000-0000-0000-0000-000000000765'),true,'Owner rotation stores a hash of the QR token');
select is(public.resolve_table_qr((select token from pg_temp.test_table_qr limit 1))->>'table_name','Workflow table E','valid QR token resolves its table name');
select is(public.resolve_table_qr(repeat('0',64))->>'valid','false','unknown QR token is not resolved');
select throws_ok($$select public.place_online_order('[{"variant_id":"00000000-0000-0000-0000-000000000731","quantity":1,"option_ids":[]}]'::jsonb,'dine_in',null,null,null,'cash',repeat('z',64),null,null,'00000000-0000-0000-0000-000000000765')$$,'22023',null,'table UUID supplied as QR token cannot claim a table');
select is((public.place_online_order('[{"variant_id":"00000000-0000-0000-0000-000000000731","quantity":1,"option_ids":[]}]'::jsonb,'dine_in',null,null,null,'cash',repeat('m',64),null,null,(select token from pg_temp.test_table_qr limit 1))->>'table_name'),'Workflow table E','QR dine-in order is linked to its server-resolved table without personal details');
select is((public.place_online_order('[{"variant_id":"00000000-0000-0000-0000-000000000731","quantity":1,"option_ids":[]}]'::jsonb,'dine_in',null,null,null,'cash',repeat('n',64),null,null,(select token from pg_temp.test_table_qr limit 1))->>'replayed'),'false','same QR can submit an independent order');
select is((select count(*)::integer from public.table_sessions s join public.orders o on o.table_session_id=s.id where o.fulfillment='dine_in' and s.status='open'),2,'multiple dine-in orders share the QR-verified table session');
select is((public.place_online_order('[{"variant_id":"00000000-0000-0000-0000-000000000731","quantity":1,"option_ids":[]}]'::jsonb,'dine_in',null,null,null,'cash',repeat('m',64),null,null,(select token from pg_temp.test_table_qr limit 1))->>'replayed'),'true','same idempotency key replays the same dine-in order');
select is((public.place_online_order('[{"variant_id":"00000000-0000-0000-0000-000000000731","quantity":1,"option_ids":[]}]'::jsonb,'pickup',null,null,null,'cash',repeat('a',64),null,null,null)->>'status'),'placed','takeaway checkout accepts no guest contact fields');
select lives_ok($$select public.revoke_table_qr('00000000-0000-0000-0000-000000000765')$$,'Owner can revoke the table QR');
select is(public.resolve_table_qr((select token from pg_temp.test_table_qr limit 1))->>'valid','false','revoked QR is no longer resolved');
select throws_ok($$select public.place_online_order('[{"variant_id":"00000000-0000-0000-0000-000000000731","quantity":1,"option_ids":[]}]'::jsonb,'dine_in',null,null,null,'cash',repeat('p',64),null,null,(select token from pg_temp.test_table_qr limit 1))$$,'22023',null,'revoked QR cannot create an order');
select ok(not has_table_privilege('anon','public.storefront_tables','SELECT'),'anonymous role cannot read the legacy public table view');
select is((public.create_pos_order(jsonb_build_array(jsonb_build_object('combo_product_id',(select id from public.products where slug='workflow-combo'),'quantity',1,'option_ids','[]'::jsonb)),'pickup','cash',repeat('k',64),null,null)->>'total_vnd')::bigint,18000::bigint,'combo checkout uses Owner-entered database price');
select is((select quantity_base from public.order_stock_reservations r join public.idempotency_keys k on k.result_order_id=r.order_id where k.scope='pos' and k.actor_key='owner:00000000-0000-0000-0000-000000000701' and k.idempotency_key=encode(extensions.digest(convert_to(repeat('k',64),'UTF8'),'sha256'),'hex') and r.ingredient_id='00000000-0000-0000-0000-000000000741'),10::numeric,'combo reservation consumes component recipe quantity');
select lives_ok($$select public.set_bank_transfer_enabled(false)$$,'Owner can disable transfer orders');
select throws_ok($$select public.place_online_order('[{"variant_id":"00000000-0000-0000-0000-000000000731","quantity":1,"option_ids":[]}]'::jsonb,'pickup','Guest','0373000003',null,'bank_transfer',repeat('o',64),null,(select config_version from public.bank_transfer_settings where id=1))$$,'22023',null,'disabled bank transfer is rejected after checkout loads');
select is((public.get_public_order_status((select order_number from public.orders where public_token_hash=extensions.digest(convert_to(repeat('e',64),'UTF8'),'sha256')),repeat('e',64))->>'status'),'placed','tracking token reads minimal public order status');
select is(public.get_public_order_status(1,repeat('f',64))->>'error_code','not_found','wrong tracking token reveals no order');
reset role;
select set_config('request.headers','{"x-forwarded-for":"198.51.100.27"}',true);
select is((select count(*) from generate_series(1,31) attempt where public._allow_order_lookup()),30::bigint,'order lookup rate limit is per client and does not lock by order number');

reset role;
update public.inventory_ledger set unit_cost_base_vnd=null where ingredient_id='00000000-0000-0000-0000-000000000741';
set local role authenticated;
select throws_ok($$select public.create_pos_order('[{"variant_id":"00000000-0000-0000-0000-000000000731","quantity":1,"option_ids":[]}]'::jsonb,'pickup','cash',repeat('g',64),null,null)$$,'23514',null,'order placement rejects unreconciled inventory cost');

select lives_ok($$select public.open_table_session(array['00000000-0000-0000-0000-000000000761'::uuid],null)$$,'owner can open a table session');
select lives_ok($$select public.open_table_session(array['00000000-0000-0000-0000-000000000762'::uuid],null)$$,'owner can open another table session');
select lives_ok($$select public.merge_table_sessions((select session_id from public.table_session_tables where table_id='00000000-0000-0000-0000-000000000761' and unlinked_at is null),(select session_id from public.table_session_tables where table_id='00000000-0000-0000-0000-000000000762' and unlinked_at is null),null)$$,'owner can merge idle open table sessions');
select is((select count(*)::integer from public.table_session_tables where session_id=(select session_id from public.table_session_tables where table_id='00000000-0000-0000-0000-000000000761' and unlinked_at is null) and unlinked_at is null),2,'merged session links both tables');
select lives_ok($$select public.split_table_from_session((select session_id from public.table_session_tables where table_id='00000000-0000-0000-0000-000000000761' and unlinked_at is null),'00000000-0000-0000-0000-000000000762',null)$$,'owner can split an idle table into a new session');
select is((select count(*)::integer from public.table_session_tables where table_id='00000000-0000-0000-0000-000000000762' and unlinked_at is null),1,'split leaves exactly one active table link');
select lives_ok($$select public.open_table_session(array['00000000-0000-0000-0000-000000000763'::uuid],null)$$,'owner can open a session for a third table');
select lives_ok($$select public.open_table_session(array['00000000-0000-0000-0000-000000000764'::uuid],null)$$,'owner can open a session for a fourth table');
select lives_ok($$select public.merge_table_sessions((select session_id from public.table_session_tables where table_id='00000000-0000-0000-0000-000000000761' and unlinked_at is null),(select session_id from public.table_session_tables where table_id='00000000-0000-0000-0000-000000000763' and unlinked_at is null),null)$$,'owner can merge a third table into an open session');
select lives_ok($$select public.move_table_between_sessions((select session_id from public.table_session_tables where table_id='00000000-0000-0000-0000-000000000761' and unlinked_at is null),(select session_id from public.table_session_tables where table_id='00000000-0000-0000-0000-000000000762' and unlinked_at is null),'00000000-0000-0000-0000-000000000763',null)$$,'owner can move a table between open sessions');
select lives_ok($$select public.merge_table_sessions((select session_id from public.table_session_tables where table_id='00000000-0000-0000-0000-000000000764' and unlinked_at is null),(select session_id from public.table_session_tables where table_id='00000000-0000-0000-0000-000000000761' and unlinked_at is null),null)$$,'merge does not resurrect a previously moved table');
select is((select count(*)::integer from public.table_session_tables where session_id=(select session_id from public.table_session_tables where table_id='00000000-0000-0000-0000-000000000764' and unlinked_at is null) and unlinked_at is null),2,'merge carries only the source session active table');

reset role;
select * from finish();
rollback;

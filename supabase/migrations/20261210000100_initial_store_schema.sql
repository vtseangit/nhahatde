begin;
create extension if not exists pgcrypto with schema extensions;
create type public.order_channel as enum ('online','pos');
create type public.fulfillment_type as enum ('pickup','delivery','dine_in');
create type public.order_status as enum ('draft','placed','accepted','preparing','ready','completed','cancelled');
create type public.payment_status as enum ('pending','authorized','captured','failed','cancelled','partially_refunded','refunded');
create type public.payment_method as enum ('cash','bank_transfer','card','other');
create type public.session_status as enum ('open','closing','closed','cancelled');
create type public.inventory_movement_type as enum ('receipt','sale_consumption','waste','adjustment','return','reversal');
create type public.promotion_discount_type as enum ('fixed','percent');

create table public.profiles (id uuid primary key references auth.users(id) on delete restrict, display_name text, role text not null default 'customer' check(role in ('customer','owner')), created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create unique index profiles_single_owner_uq on public.profiles(role) where role='owner';
create function public.is_store_owner() returns boolean language sql stable security definer set search_path = '' as $$ select exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='owner') $$;
revoke all on function public.is_store_owner() from public;
grant execute on function public.is_store_owner() to anon, authenticated;
create table public.store_settings (id smallint primary key default 1 check(id=1), store_name text not null default 'NHÀ HẠT DẺ', timezone text not null default 'Asia/Ho_Chi_Minh', currency text not null default 'VND' check(currency='VND'), created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.categories (id uuid primary key default gen_random_uuid(), name text not null, slug text not null unique, sort_order integer not null default 0, is_active boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.products (id uuid primary key default gen_random_uuid(), category_id uuid references public.categories(id) on delete set null, name text not null, slug text not null unique, description text, image_path text, is_active boolean not null default false, is_combo boolean not null default false, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.product_variants (id uuid primary key default gen_random_uuid(), product_id uuid not null references public.products(id) on delete restrict, name text not null, sku text unique, price_vnd bigint not null check(price_vnd>=0), is_active boolean not null default false, sort_order integer not null default 0, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(product_id,name));
create table public.option_groups (id uuid primary key default gen_random_uuid(), name text not null, min_selections integer not null default 0 check(min_selections>=0), max_selections integer not null default 1 check(max_selections>=min_selections), is_required boolean not null default false check(is_required=(min_selections>0)), is_active boolean not null default true, created_at timestamptz not null default now());
create table public.options (id uuid primary key default gen_random_uuid(), option_group_id uuid not null references public.option_groups(id) on delete restrict, name text not null, price_delta_vnd bigint not null default 0 check(price_delta_vnd>=0), is_active boolean not null default true, sort_order integer not null default 0, unique(option_group_id,name));
create table public.product_option_groups (product_id uuid not null references public.products(id) on delete cascade, option_group_id uuid not null references public.option_groups(id) on delete restrict, sort_order integer not null default 0, primary key(product_id,option_group_id));
create table public.combos (product_id uuid primary key references public.products(id) on delete restrict, price_vnd bigint not null check(price_vnd>=0), is_active boolean not null default false);
create table public.combo_items (id uuid primary key default gen_random_uuid(), combo_product_id uuid not null references public.combos(product_id) on delete cascade, component_variant_id uuid not null references public.product_variants(id) on delete restrict, quantity integer not null default 1 check(quantity>0), is_selectable boolean not null default false, sort_order integer not null default 0);
create table public.customers (id uuid primary key default gen_random_uuid(), profile_id uuid unique references public.profiles(id) on delete set null, full_name text, phone text, email text, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index customers_phone_idx on public.customers(phone) where phone is not null;
create table public.dining_tables (id uuid primary key default gen_random_uuid(), name text not null unique, capacity integer check(capacity is null or capacity>0), is_active boolean not null default true, created_at timestamptz not null default now());
create table public.table_sessions (id uuid primary key default gen_random_uuid(), status public.session_status not null default 'open', opened_at timestamptz not null default now(), closed_at timestamptz, opened_by uuid references public.profiles(id), closed_by uuid references public.profiles(id), note text, check((status in ('closed','cancelled'))=(closed_at is not null)));
create table public.table_session_tables (session_id uuid not null references public.table_sessions(id) on delete restrict, table_id uuid not null references public.dining_tables(id) on delete restrict, linked_at timestamptz not null default now(), unlinked_at timestamptz, primary key(session_id,table_id,linked_at));
create unique index one_active_session_per_table on public.table_session_tables(table_id) where unlinked_at is null;
create table public.orders (id uuid primary key default gen_random_uuid(), order_number bigint generated always as identity unique, channel public.order_channel not null, fulfillment public.fulfillment_type not null, status public.order_status not null default 'draft', customer_id uuid references public.customers(id) on delete set null, table_session_id uuid references public.table_sessions(id) on delete restrict, guest_name text, guest_phone text, guest_email text, guest_address jsonb, public_token_hash bytea unique, currency text not null default 'VND' check(currency='VND'), subtotal_vnd bigint not null default 0 check(subtotal_vnd>=0), discount_vnd bigint not null default 0 check(discount_vnd>=0), tax_vnd bigint not null default 0 check(tax_vnd>=0), total_vnd bigint not null default 0 check(total_vnd>=0), note text, created_at timestamptz not null default now(), placed_at timestamptz, completed_at timestamptz, cancelled_at timestamptz, created_by uuid references public.profiles(id), check(discount_vnd<=subtotal_vnd), check(total_vnd=subtotal_vnd-discount_vnd+tax_vnd), check(channel<>'online' or guest_phone is not null or guest_email is not null or customer_id is not null), check(fulfillment<>'dine_in' or table_session_id is not null));
create index orders_created_idx on public.orders(created_at desc);
create index orders_open_idx on public.orders(status,created_at) where status in ('placed','accepted','preparing','ready');
create index orders_customer_idx on public.orders(customer_id,created_at desc) where customer_id is not null;
create index orders_table_session_idx on public.orders(table_session_id) where table_session_id is not null;
create table public.order_items (id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders(id) on delete restrict, product_variant_id uuid references public.product_variants(id) on delete set null, combo_product_id uuid references public.combos(product_id) on delete set null, item_snapshot jsonb not null, quantity integer not null check(quantity>0), unit_price_vnd bigint not null check(unit_price_vnd>=0), discount_vnd bigint not null default 0 check(discount_vnd>=0), line_total_vnd bigint generated always as(unit_price_vnd*quantity-discount_vnd) stored, selected_options jsonb not null default '[]'::jsonb, created_at timestamptz not null default now(), check(num_nonnulls(product_variant_id,combo_product_id)=1), check(discount_vnd<=unit_price_vnd*quantity));
create index order_items_order_idx on public.order_items(order_id);
create table public.order_status_events (id bigint generated always as identity primary key, order_id uuid not null references public.orders(id) on delete restrict, from_status public.order_status, to_status public.order_status not null, actor_id uuid references public.profiles(id), note text, created_at timestamptz not null default now());
create index order_events_order_idx on public.order_status_events(order_id,created_at);
create table public.payments (id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders(id) on delete restrict, method public.payment_method not null, status public.payment_status not null default 'pending', amount_vnd bigint not null check(amount_vnd>0), refunded_vnd bigint not null default 0 check(refunded_vnd between 0 and amount_vnd), provider text, provider_reference text, provider_event_id text, captured_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), check((status in ('captured','partially_refunded','refunded'))=(captured_at is not null)), check(status<>'partially_refunded' or (refunded_vnd>0 and refunded_vnd<amount_vnd)), check(status<>'refunded' or refunded_vnd=amount_vnd));
create unique index payments_provider_reference_uq on public.payments(provider,provider_reference) where provider_reference is not null;
create unique index payments_provider_event_uq on public.payments(provider,provider_event_id) where provider_event_id is not null;
create index payments_order_idx on public.payments(order_id,created_at);
create index payments_pending_idx on public.payments(created_at) where status='pending';
create table public.payment_events (id bigint generated always as identity primary key, payment_id uuid not null references public.payments(id) on delete restrict, from_status public.payment_status, to_status public.payment_status not null, actor_id uuid references public.profiles(id), provider_event_id text, note text, created_at timestamptz not null default now());
create index payment_events_payment_idx on public.payment_events(payment_id,created_at);
create unique index payment_events_provider_event_uq on public.payment_events(provider_event_id) where provider_event_id is not null;
create table public.promotions (id uuid primary key default gen_random_uuid(), code text not null unique, name text not null, discount_type public.promotion_discount_type not null, fixed_discount_vnd bigint check(fixed_discount_vnd is null or fixed_discount_vnd>0), percent_discount numeric(5,2) check(percent_discount is null or percent_discount>0 and percent_discount<=100), starts_at timestamptz, ends_at timestamptz, minimum_order_vnd bigint not null default 0 check(minimum_order_vnd>=0), max_redemptions integer check(max_redemptions is null or max_redemptions>0), is_active boolean not null default false, created_at timestamptz not null default now(), check(ends_at is null or starts_at is null or ends_at>starts_at), check((discount_type='fixed' and fixed_discount_vnd is not null and percent_discount is null) or (discount_type='percent' and percent_discount is not null and fixed_discount_vnd is null)));
create index promotions_active_window_idx on public.promotions(starts_at,ends_at) where is_active;
create table public.promotion_redemptions (id uuid primary key default gen_random_uuid(), promotion_id uuid not null references public.promotions(id) on delete restrict, order_id uuid not null unique references public.orders(id) on delete restrict, customer_id uuid references public.customers(id) on delete set null, discount_vnd bigint not null check(discount_vnd>0), redeemed_at timestamptz not null default now());
create index promotion_redemptions_promotion_idx on public.promotion_redemptions(promotion_id,redeemed_at);
create table public.idempotency_keys (id uuid primary key default gen_random_uuid(), scope text not null, actor_key text not null, idempotency_key text not null, request_hash bytea not null, result_order_id uuid references public.orders(id) on delete restrict, created_at timestamptz not null default now(), expires_at timestamptz, unique(scope,actor_key,idempotency_key));
create table public.ingredients (id uuid primary key default gen_random_uuid(), name text not null unique, base_unit text not null, is_active boolean not null default true, created_at timestamptz not null default now());
create table public.recipes (id uuid primary key default gen_random_uuid(), product_variant_id uuid references public.product_variants(id) on delete restrict, combo_product_id uuid references public.combos(product_id) on delete restrict, version integer not null check(version>0), is_active boolean not null default true, effective_from timestamptz not null default now(), effective_to timestamptz, check(num_nonnulls(product_variant_id,combo_product_id)=1), check(effective_to is null or effective_to>effective_from));
create unique index recipes_variant_version_uq on public.recipes(product_variant_id,version) where product_variant_id is not null;
create unique index recipes_combo_version_uq on public.recipes(combo_product_id,version) where combo_product_id is not null;
create table public.recipe_items (recipe_id uuid not null references public.recipes(id) on delete restrict, ingredient_id uuid not null references public.ingredients(id) on delete restrict, quantity numeric(18,6) not null check(quantity>0), unit text not null, primary key(recipe_id,ingredient_id));
create table public.inventory_ledger (id uuid primary key default gen_random_uuid(), ingredient_id uuid not null references public.ingredients(id) on delete restrict, movement_type public.inventory_movement_type not null, quantity numeric(18,6) not null check(quantity<>0), unit text not null, unit_cost_vnd bigint check(unit_cost_vnd is null or unit_cost_vnd>=0), occurred_at timestamptz not null default now(), source_type text not null, source_id text not null, idempotency_key text not null unique, reverses_id uuid references public.inventory_ledger(id) on delete restrict, actor_id uuid references public.profiles(id), note text, created_at timestamptz not null default now(), check((movement_type='sale_consumption' and quantity<0) or movement_type<>'sale_consumption'));
create index inventory_ingredient_date_idx on public.inventory_ledger(ingredient_id,occurred_at desc);
create index inventory_source_idx on public.inventory_ledger(source_type,source_id);
create table public.expenses (id uuid primary key default gen_random_uuid(), description text not null, category text not null, amount_vnd bigint not null check(amount_vnd>0), occurred_at timestamptz not null default now(), payment_method public.payment_method, note text, created_by uuid references public.profiles(id), created_at timestamptz not null default now());
create index expenses_date_idx on public.expenses(occurred_at desc);
create table public.audit_logs (id bigint generated always as identity primary key, actor_id uuid references public.profiles(id), action text not null, entity_type text not null, entity_id text, details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now());
create index audit_entity_idx on public.audit_logs(entity_type,entity_id,created_at desc);

create function public.transition_order(p_order_id uuid,p_to public.order_status,p_note text default null) returns public.orders language plpgsql security definer set search_path = '' as $$
declare v_order public.orders; v_from public.order_status;
begin
 if not public.is_store_owner() then raise exception 'not authorized' using errcode='42501'; end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'order not found' using errcode='P0002'; end if;
 v_from:=v_order.status;
 if not ((v_from='draft' and p_to in ('placed','cancelled')) or (v_from='placed' and p_to in ('accepted','cancelled')) or (v_from='accepted' and p_to in ('preparing','cancelled')) or (v_from='preparing' and p_to in ('ready','cancelled')) or (v_from='ready' and p_to='completed')) then raise exception 'invalid order transition' using errcode='22023'; end if;
 update public.orders set status=p_to, placed_at=case when p_to='placed' then now() else placed_at end, completed_at=case when p_to='completed' then now() else completed_at end, cancelled_at=case when p_to='cancelled' then now() else cancelled_at end where id=p_order_id returning * into v_order;
 insert into public.order_status_events(order_id,from_status,to_status,actor_id,note) values(p_order_id,v_from,p_to,auth.uid(),p_note);
 insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'order.transition','order',p_order_id::text,jsonb_build_object('from',v_from,'to',p_to,'note',p_note));
 return v_order;
end; $$;
revoke all on function public.transition_order(uuid,public.order_status,text) from public;
grant execute on function public.transition_order(uuid,public.order_status,text) to authenticated;

create function public.transition_payment(p_payment_id uuid,p_to public.payment_status,p_refunded_vnd bigint default null,p_note text default null) returns public.payments language plpgsql security definer set search_path = '' as $$
declare v_payment public.payments; v_from public.payment_status; v_refund bigint;
begin
 if not public.is_store_owner() then raise exception 'not authorized' using errcode='42501'; end if;
 select * into v_payment from public.payments where id=p_payment_id for update;
 if not found then raise exception 'payment not found' using errcode='P0002'; end if;
 v_from:=v_payment.status;
 if not ((v_from='pending' and p_to in ('authorized','captured','failed','cancelled')) or (v_from='authorized' and p_to in ('captured','failed','cancelled')) or (v_from='captured' and p_to in ('partially_refunded','refunded')) or (v_from='partially_refunded' and p_to in ('partially_refunded','refunded'))) then raise exception 'invalid payment transition' using errcode='22023'; end if;
 if p_to='partially_refunded' then
  if p_refunded_vnd is null or p_refunded_vnd<=v_payment.refunded_vnd or p_refunded_vnd>=v_payment.amount_vnd then raise exception 'invalid partial refund amount' using errcode='22023'; end if;
  v_refund:=p_refunded_vnd;
 elsif p_to='refunded' then
  v_refund:=v_payment.amount_vnd;
 elsif p_refunded_vnd is not null then
  raise exception 'refund amount only applies to refund transitions' using errcode='22023';
 else
  v_refund:=v_payment.refunded_vnd;
 end if;
 update public.payments set status=p_to, refunded_vnd=v_refund, captured_at=case when p_to='captured' then now() else captured_at end, updated_at=now() where id=p_payment_id returning * into v_payment;
 insert into public.payment_events(payment_id,from_status,to_status,actor_id,note) values(p_payment_id,v_from,p_to,auth.uid(),p_note);
 insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'payment.transition','payment',p_payment_id::text,jsonb_build_object('from',v_from,'to',p_to,'refunded_vnd',v_refund,'note',p_note));
 return v_payment;
end; $$;
revoke all on function public.transition_payment(uuid,public.payment_status,bigint,text) from public;
grant execute on function public.transition_payment(uuid,public.payment_status,bigint,text) to authenticated;

create function public.transition_table_session(p_session_id uuid,p_to public.session_status,p_note text default null) returns public.table_sessions language plpgsql security definer set search_path = '' as $$
declare v_session public.table_sessions; v_from public.session_status;
begin
 if not public.is_store_owner() then raise exception 'not authorized' using errcode='42501'; end if;
 select * into v_session from public.table_sessions where id=p_session_id for update;
 if not found then raise exception 'table session not found' using errcode='P0002'; end if;
 v_from:=v_session.status;
 if not ((v_from='open' and p_to in ('closing','cancelled')) or (v_from='closing' and p_to='closed')) then raise exception 'invalid table session transition' using errcode='22023'; end if;
 if p_to in ('closing','cancelled') and exists(select 1 from public.orders o where o.table_session_id=p_session_id and o.status not in ('completed','cancelled')) then raise exception 'table session has unsettled orders' using errcode='22023'; end if;
 update public.table_sessions set status=p_to,closed_at=case when p_to in ('closed','cancelled') then now() else null end,closed_by=case when p_to in ('closed','cancelled') then auth.uid() else null end where id=p_session_id returning * into v_session;
 if p_to in ('closed','cancelled') then update public.table_session_tables set unlinked_at=now() where session_id=p_session_id and unlinked_at is null; end if;
 insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'table_session.transition','table_session',p_session_id::text,jsonb_build_object('from',v_from,'to',p_to,'note',p_note));
 return v_session;
end; $$;
revoke all on function public.transition_table_session(uuid,public.session_status,text) from public;
grant execute on function public.transition_table_session(uuid,public.session_status,text) to authenticated;

create function public.post_inventory_movement(p_ingredient_id uuid,p_type public.inventory_movement_type,p_quantity numeric,p_unit text,p_unit_cost_vnd bigint,p_source_type text,p_source_id text,p_idempotency_key text,p_reverses_id uuid default null,p_note text default null) returns public.inventory_ledger language plpgsql security definer set search_path = '' as $$
declare v_row public.inventory_ledger; v_existing public.inventory_ledger;
begin
 if not public.is_store_owner() then raise exception 'not authorized' using errcode='42501'; end if;
 if p_quantity=0 or p_unit='' or p_source_type='' or p_source_id='' or p_idempotency_key='' then raise exception 'invalid inventory movement input' using errcode='22023'; end if;
 if p_type='sale_consumption' and p_quantity>=0 then raise exception 'sale consumption must be negative' using errcode='22023'; end if;
 insert into public.inventory_ledger(ingredient_id,movement_type,quantity,unit,unit_cost_vnd,source_type,source_id,idempotency_key,reverses_id,actor_id,note)
 values(p_ingredient_id,p_type,p_quantity,p_unit,p_unit_cost_vnd,p_source_type,p_source_id,p_idempotency_key,p_reverses_id,auth.uid(),p_note)
 on conflict(idempotency_key) do nothing returning * into v_row;
 if not found then
  select * into v_existing from public.inventory_ledger where idempotency_key=p_idempotency_key;
  if (v_existing.ingredient_id,v_existing.movement_type,v_existing.quantity,v_existing.unit,v_existing.unit_cost_vnd,v_existing.source_type,v_existing.source_id,v_existing.reverses_id)
     is distinct from (p_ingredient_id,p_type,p_quantity,p_unit,p_unit_cost_vnd,p_source_type,p_source_id,p_reverses_id) then
   raise exception 'idempotency key reused with different inventory movement' using errcode='22023';
  end if;
  return v_existing;
 end if;
 insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'inventory.post','inventory_ledger',v_row.id::text,jsonb_build_object('ingredient_id',p_ingredient_id,'type',p_type,'quantity',p_quantity,'source_type',p_source_type,'source_id',p_source_id));
 return v_row;
end; $$;
revoke all on function public.post_inventory_movement(uuid,public.inventory_movement_type,numeric,text,bigint,text,text,text,uuid,text) from public;
grant execute on function public.post_inventory_movement(uuid,public.inventory_movement_type,numeric,text,bigint,text,text,text,uuid,text) to authenticated;

do $$ declare t text; begin
 foreach t in array array['profiles','store_settings','categories','products','product_variants','option_groups','options','product_option_groups','combos','combo_items','customers','dining_tables','table_sessions','table_session_tables','orders','order_items','order_status_events','payments','payment_events','idempotency_keys','promotions','promotion_redemptions','ingredients','recipes','recipe_items','inventory_ledger','expenses','audit_logs'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('create policy owner_select on public.%I for select to authenticated using(public.is_store_owner())',t);
 end loop;
end $$;
create policy public_active_categories on public.categories for select to anon,authenticated using(is_active);
create policy public_active_products on public.products for select to anon,authenticated using(is_active);
create policy public_active_variants on public.product_variants for select to anon,authenticated using(is_active and exists(select 1 from public.products p where p.id=product_id and p.is_active));
create policy public_active_option_groups on public.option_groups for select to anon,authenticated using(is_active);
create policy public_active_options on public.options for select to anon,authenticated using(is_active);
create policy public_active_product_option_groups on public.product_option_groups for select to anon,authenticated using(exists(select 1 from public.products p where p.id=product_id and p.is_active) and exists(select 1 from public.option_groups g where g.id=option_group_id and g.is_active));
create policy public_active_combos on public.combos for select to anon,authenticated using(is_active and exists(select 1 from public.products p where p.id=product_id and p.is_active));
create policy public_active_combo_items on public.combo_items for select to anon,authenticated using(exists(select 1 from public.combos c join public.products p on p.id=c.product_id where c.product_id=combo_product_id and c.is_active and p.is_active));
-- Keep operational settings private. The public storefront gets only the store name.
create view public.storefront_settings as
  select store_name from public.store_settings where id=1;
revoke all on public.store_settings from anon, public;
grant select on public.storefront_settings to anon, authenticated;
create policy profile_self_select on public.profiles for select to authenticated using(id=(select auth.uid()));
do $$ declare t text; begin
 foreach t in array array['profiles','store_settings','categories','products','product_variants','option_groups','options','product_option_groups','combos','combo_items','customers','dining_tables','promotions','ingredients','recipes','recipe_items','expenses'] loop
  execute format('create policy owner_insert on public.%I for insert to authenticated with check(public.is_store_owner())',t);
  execute format('create policy owner_update on public.%I for update to authenticated using(public.is_store_owner()) with check(public.is_store_owner())',t);
  execute format('create policy owner_delete on public.%I for delete to authenticated using(public.is_store_owner())',t);
 end loop;
end $$;
commit;

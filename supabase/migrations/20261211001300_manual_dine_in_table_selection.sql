begin;

-- The owner asked for four customer-facing tables. Ensure these four are
-- selectable while preserving capacity and all existing session links.
insert into public.dining_tables(name, is_active)
values (U&'B\00E0n 1', true), (U&'B\00E0n 2', true),
       (U&'B\00E0n 3', true), (U&'B\00E0n 4', true)
on conflict (name) do update set is_active = true;

-- Let customers choose an active table from the checkout list. Open sessions
-- remain selectable so another order can join the same table; closing tables
-- are excluded and rejected again inside the order RPC.
create or replace view public.storefront_tables as
  select t.id, t.name
  from public.dining_tables t
  where t.is_active
    and not exists (
      select 1
      from public.table_session_tables st
      join public.table_sessions s on s.id = st.session_id
      where st.table_id = t.id
        and st.unlinked_at is null
        and s.status = 'closing'
    );
grant select on public.storefront_tables to anon, authenticated;

-- The previous migration used QR tokens. This storefront uses an explicit
-- table selector, while keeping availability checks and session linking in a
-- trusted database function.
drop function if exists public.place_online_order(
  jsonb, public.fulfillment_type, text, text, text, public.payment_method,
  text, text, uuid, text
);
drop function if exists public.place_online_order(
  jsonb, public.fulfillment_type, text, text, text, public.payment_method,
  text, text, uuid, uuid
);

create function public.place_online_order(
  p_items jsonb,
  p_fulfillment public.fulfillment_type,
  p_guest_name text,
  p_guest_phone text,
  p_guest_email text,
  p_payment_method public.payment_method,
  p_idempotency_key text,
  p_note text default null,
  p_bank_settings_version uuid default null,
  p_table_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_bank public.bank_transfer_settings;
  v_bank_found boolean := false;
  v_result jsonb;
  v_snapshot jsonb;
  v_order_id uuid;
  v_session_id uuid;
  v_table_name text;
  v_existing_table_id uuid;
  v_replayed boolean;
begin
  if nullif(trim(coalesce(p_guest_name, '')), '') is null
     or length(trim(p_guest_name)) > 120 then
    raise exception 'guest name is required (maximum 120 characters)' using errcode = '22023';
  end if;
  if p_fulfillment not in ('pickup', 'dine_in')
     or (p_fulfillment = 'pickup' and p_table_id is not null)
     or (p_fulfillment = 'dine_in' and p_table_id is null) then
    raise exception 'choose pickup or select a dine-in table' using errcode = '22023';
  end if;

  if p_fulfillment = 'dine_in' then
    select t.name into v_table_name
    from public.dining_tables t
    where t.id = p_table_id and t.is_active
    for update;
    if not found then
      raise exception 'selected table is unavailable' using errcode = '23505';
    end if;
    if exists (
      select 1
      from public.table_session_tables st
      join public.table_sessions s on s.id = st.session_id
      where st.table_id = p_table_id
        and st.unlinked_at is null
        and s.status = 'closing'
    ) then
      raise exception 'selected table is closing' using errcode = '55000';
    end if;
  end if;

  if p_payment_method = 'bank_transfer' then
    select * into v_bank
    from public.bank_transfer_settings
    where id = 1
    for share;
    v_bank_found := found;
  end if;

  v_result := public._create_order_core(
    'online', p_fulfillment, p_items, p_idempotency_key,
    p_payment_method, trim(p_guest_name), p_guest_phone, p_guest_email,
    null, p_note, null
  );
  if v_result ? 'error_code' then return v_result; end if;
  v_order_id := (v_result ->> 'order_id')::uuid;
  v_replayed := coalesce((v_result ->> 'replayed')::boolean, false);

  if v_replayed and p_fulfillment = 'dine_in' then
    select st.table_id into v_existing_table_id
    from public.orders o
    left join public.table_session_tables st
      on st.session_id = o.table_session_id and st.unlinked_at is null
    where o.id = v_order_id
    order by st.linked_at desc
    limit 1;
    if v_existing_table_id is distinct from p_table_id then
      raise exception 'idempotency key was already used for a different table' using errcode = '22023';
    end if;
  end if;

  if not v_replayed and p_payment_method = 'bank_transfer' then
    if not v_bank_found or not v_bank.is_enabled
       or p_bank_settings_version is distinct from v_bank.config_version then
      raise exception 'bank transfer is disabled or settings changed; reload checkout' using errcode = '22023';
    end if;
    v_snapshot := jsonb_build_object(
      'bank_name', v_bank.bank_name,
      'bank_bin', v_bank.bank_bin,
      'account_number', v_bank.account_number,
      'account_holder', v_bank.account_holder,
      'qr_path', v_bank.qr_path,
      'config_version', v_bank.config_version
    );
    update public.payments
    set bank_transfer_snapshot = v_snapshot
    where order_id = v_order_id and method = 'bank_transfer';
  elsif p_payment_method = 'bank_transfer' then
    select bank_transfer_snapshot into v_snapshot
    from public.payments
    where order_id = v_order_id and method = 'bank_transfer';
  end if;

  if not v_replayed and p_fulfillment = 'dine_in' then
    select s.id into v_session_id
    from public.table_session_tables st
    join public.table_sessions s on s.id = st.session_id
    where st.table_id = p_table_id
      and st.unlinked_at is null
      and s.status = 'open'
    order by s.opened_at desc
    limit 1
    for update of s;
    if v_session_id is null then
      insert into public.table_sessions(status, opened_by, note)
      values ('open', null, 'Guest dine-in order ' || (v_result ->> 'order_number'))
      returning id into v_session_id;
      insert into public.table_session_tables(session_id, table_id)
      values (v_session_id, p_table_id);
      insert into public.audit_logs(actor_id, action, entity_type, entity_id, details)
      values (null, 'guest.table_session.open', 'table_session', v_session_id::text,
        jsonb_build_object('order_number', v_result ->> 'order_number', 'table_id', p_table_id));
    end if;
    update public.orders set table_session_id = v_session_id where id = v_order_id;
    insert into public.audit_logs(actor_id, action, entity_type, entity_id, details)
    values (null, 'guest.order.table_link', 'order', v_order_id::text,
      jsonb_build_object('order_number', v_result ->> 'order_number', 'table_id', p_table_id, 'table_name', v_table_name));
  end if;

  return v_result || jsonb_build_object(
    'fulfillment', p_fulfillment,
    'table_id', p_table_id,
    'table_name', v_table_name,
    'bank_transfer_snapshot', v_snapshot
  );
end;
$$;

revoke all on function public.place_online_order(
  jsonb, public.fulfillment_type, text, text, text, public.payment_method,
  text, text, uuid, uuid
) from public;
grant execute on function public.place_online_order(
  jsonb, public.fulfillment_type, text, text, text, public.payment_method,
  text, text, uuid, uuid
) to anon, authenticated;

commit;

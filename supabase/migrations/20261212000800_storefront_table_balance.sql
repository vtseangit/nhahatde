begin;

-- Give a scanned table QR an id so checkout can preselect that exact table.
create or replace function public.resolve_table_qr(p_table_qr_token text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_table_id uuid;
  v_table_name text;
begin
  if p_table_qr_token is null or p_table_qr_token !~ '^[a-f0-9]{64}$' then
    return jsonb_build_object('valid', false);
  end if;
  select t.id, t.name into v_table_id, v_table_name
  from public.dining_tables t
  where t.is_active
    and t.qr_token_hash = extensions.digest(convert_to(p_table_qr_token, 'UTF8'), 'sha256');
  if not found then return jsonb_build_object('valid', false); end if;
  return jsonb_build_object('valid', true, 'table_id', v_table_id, 'table_name', v_table_name);
end;
$$;
revoke all on function public.resolve_table_qr(text) from public;
grant execute on function public.resolve_table_qr(text) to anon, authenticated;

-- Expose only an aggregate due amount; guest/order/payment details remain private.
create or replace function public.get_storefront_table_balance(p_table_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object(
    'table_id', t.id,
    'table_name', t.name,
    'total_unpaid_vnd', coalesce(sum(greatest(p.amount_vnd - p.refunded_vnd, 0))
      filter (where p.status in ('pending', 'authorized', 'partially_refunded') and o.status <> 'cancelled'), 0)
  ) into v_result
  from public.dining_tables t
  left join public.table_session_tables st on st.table_id = t.id and st.unlinked_at is null
  left join public.table_sessions s on s.id = st.session_id and s.status in ('open', 'closing')
  left join public.orders o on o.table_session_id = s.id and o.fulfillment = 'dine_in'
  left join public.payments p on p.order_id = o.id
  where t.id = p_table_id and t.is_active
  group by t.id, t.name;
  if v_result is null then return jsonb_build_object('error_code', 'table_unavailable'); end if;
  return v_result;
end;
$$;
revoke all on function public.get_storefront_table_balance(uuid) from public;
grant execute on function public.get_storefront_table_balance(uuid) to anon, authenticated;

commit;

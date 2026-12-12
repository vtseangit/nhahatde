begin;

-- The tracking token is a 256-bit random secret, so customers do not need to
-- know or enter the sequential order number to retrieve their order status.
create or replace function public.get_public_order_status(p_tracking_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_order public.orders;
begin
  if coalesce(p_tracking_token, '') !~* '^[a-f0-9]{64}$' then
    return jsonb_build_object('error_code','not_found');
  end if;

  if not public._allow_order_lookup() then
    return jsonb_build_object('error_code','not_found');
  end if;

  select * into v_order
  from public.orders o
  where o.public_token_hash=extensions.digest(
    pg_catalog.convert_to(pg_catalog.lower(p_tracking_token),'UTF8'),'sha256'
  );
  if not found then
    return jsonb_build_object('error_code','not_found');
  end if;

  return jsonb_build_object(
    'status',v_order.status,
    'fulfillment',v_order.fulfillment,
    'total_vnd',v_order.total_vnd,
    'currency',v_order.currency,
    'created_at',v_order.created_at,
    'items',coalesce((
      select jsonb_agg(jsonb_build_object(
        'snapshot',oi.item_snapshot,
        'quantity',oi.quantity,
        'line_total_vnd',oi.line_total_vnd
      ) order by oi.created_at)
      from public.order_items oi where oi.order_id=v_order.id
    ),'[]'::jsonb)
  );
end;
$$;
revoke all on function public.get_public_order_status(text) from public;
grant execute on function public.get_public_order_status(text) to anon,authenticated;
notify pgrst, 'reload schema';

commit;

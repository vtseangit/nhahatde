begin;

-- Owner-only order mutations must not be callable by guests. Default function
-- privileges may grant EXECUTE to anon independently of the PUBLIC grant.
revoke execute on function public.transition_order(uuid,public.order_status,text)
  from public, anon;
revoke execute on function public.create_pos_order(jsonb,public.fulfillment_type,public.payment_method,text,uuid,text)
  from public, anon;

-- The existing authenticated grants remain in place for the Owner RPC flows.
commit;

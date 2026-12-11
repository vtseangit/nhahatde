begin;

-- These stateful management RPCs are Owner-only. Supabase default function
-- privileges can grant anon directly, independently of PUBLIC grants.
revoke execute on function public.transition_payment(uuid,public.payment_status,bigint,text)
  from public, anon;
revoke execute on function public.transition_table_session(uuid,public.session_status,text)
  from public, anon;
revoke execute on function public.post_inventory_movement(uuid,public.inventory_movement_type,numeric,text,bigint,text,text,text,uuid,text)
  from public, anon;
revoke execute on function public.open_table_session(uuid[],text)
  from public, anon;
revoke execute on function public.merge_table_sessions(uuid,uuid,text)
  from public, anon;
revoke execute on function public.split_table_from_session(uuid,uuid,text)
  from public, anon;
revoke execute on function public.move_table_between_sessions(uuid,uuid,uuid,text)
  from public, anon;

commit;

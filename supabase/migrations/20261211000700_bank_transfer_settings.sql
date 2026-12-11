begin;
create table public.bank_transfer_settings (
 id smallint primary key default 1 check(id=1), bank_name text not null check(length(trim(bank_name)) between 2 and 100),
 bank_bin text not null check(bank_bin ~ '^[0-9]{6}$'), account_number text not null check(account_number ~ '^[0-9]{1,32}$'),
 account_holder text not null check(length(trim(account_holder)) between 2 and 100), qr_path text not null check(qr_path ~ '^payment/[a-f0-9-]{36}[.](png|jpg|webp)$'),
 qr_payload text not null check(length(qr_payload) between 50 and 4096), config_version uuid not null default gen_random_uuid(),
 updated_by uuid not null references public.profiles(id), updated_at timestamptz not null default now()
);
alter table public.bank_transfer_settings enable row level security;
create policy bank_transfer_owner_read on public.bank_transfer_settings for select to authenticated using(public.is_store_owner());
revoke all on public.bank_transfer_settings from public,anon,authenticated;
grant select on public.bank_transfer_settings to authenticated;
create function public.save_bank_transfer_settings(p_bank_name text,p_bank_bin text,p_account_number text,p_account_holder text,p_qr_path text,p_qr_payload text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_store_owner() then raise exception 'owner required' using errcode='42501'; end if;
 if length(trim(p_bank_name)) not between 2 and 100 or p_bank_bin !~ '^[0-9]{6}$' or p_account_number !~ '^[0-9]{1,32}$'
  or length(trim(p_account_holder)) not between 2 and 100 or p_qr_path !~ '^payment/[a-f0-9-]{36}[.](png|jpg|webp)$'
  or length(p_qr_payload) not between 50 and 4096 then raise exception 'invalid bank settings' using errcode='22023'; end if;
 insert into public.bank_transfer_settings(id,bank_name,bank_bin,account_number,account_holder,qr_path,qr_payload,config_version,updated_by,updated_at)
 values(1,trim(p_bank_name),p_bank_bin,p_account_number,upper(trim(p_account_holder)),p_qr_path,p_qr_payload,gen_random_uuid(),auth.uid(),now())
 on conflict(id) do update set bank_name=excluded.bank_name,bank_bin=excluded.bank_bin,account_number=excluded.account_number,
 account_holder=excluded.account_holder,qr_path=excluded.qr_path,qr_payload=excluded.qr_payload,config_version=gen_random_uuid(),updated_by=excluded.updated_by,updated_at=excluded.updated_at;
 insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'bank_transfer.settings.update','bank_transfer_settings','1',
 jsonb_build_object('bank_bin',p_bank_bin,'account_number_last4',right(p_account_number,4),'qr_payload_crc',right(p_qr_payload,4)));
end $$;
revoke all on function public.save_bank_transfer_settings(text,text,text,text,text,text) from public,anon;
grant execute on function public.save_bank_transfer_settings(text,text,text,text,text,text) to authenticated;
drop function public.place_online_order(jsonb,text,text,text,public.payment_method,text,text);
create function public.place_online_order(
 p_items jsonb,p_guest_name text,p_guest_phone text,p_guest_email text,
 p_payment_method public.payment_method,p_idempotency_key text,p_note text default null,p_bank_settings_version uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_config_version uuid;
begin
 if p_payment_method='bank_transfer' then
   select config_version into v_config_version from public.bank_transfer_settings where id=1 for share;
   if not found or p_bank_settings_version is distinct from v_config_version then
     raise exception 'bank transfer settings changed; reload checkout' using errcode='22023';
   end if;
 end if;
 return public._create_order_core('online','pickup',p_items,p_idempotency_key,p_payment_method,p_guest_name,p_guest_phone,p_guest_email,null,p_note,null);
end $$;
revoke all on function public.place_online_order(jsonb,text,text,text,public.payment_method,text,text,uuid) from public;
grant execute on function public.place_online_order(jsonb,text,text,text,public.payment_method,text,text,uuid) to anon,authenticated;
create view public.storefront_bank_transfer as select bank_name,bank_bin,account_number,account_holder,qr_path,config_version from public.bank_transfer_settings where id=1;
grant select on public.storefront_bank_transfer to anon,authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('payment-qr','payment-qr',true,2097152,array['image/png','image/jpeg','image/webp'])
on conflict(id) do update set public=true,file_size_limit=2097152,allowed_mime_types=array['image/png','image/jpeg','image/webp'];
create policy payment_qr_owner_select on storage.objects for select to authenticated using(bucket_id='payment-qr' and name like 'payment/%' and public.is_store_owner());
create policy payment_qr_owner_insert on storage.objects for insert to authenticated with check(bucket_id='payment-qr' and name like 'payment/%' and public.is_store_owner());
create policy payment_qr_owner_update on storage.objects for update to authenticated using(bucket_id='payment-qr' and name like 'payment/%' and public.is_store_owner()) with check(bucket_id='payment-qr' and name like 'payment/%' and public.is_store_owner());
create policy payment_qr_owner_delete on storage.objects for delete to authenticated using(bucket_id='payment-qr' and name like 'payment/%' and public.is_store_owner());
commit;

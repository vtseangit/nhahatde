begin;

-- Customer menu photos are public, while every upload and deletion is Owner-only.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  2097152,
  array['image/webp']
)
on conflict (id) do update
set public = true,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy product_images_owner_select
  on storage.objects for select to authenticated
  using (bucket_id = 'product-images' and name like 'products/%' and public.is_store_owner());

create policy product_images_owner_insert
  on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and name like 'products/%' and public.is_store_owner());

create policy product_images_owner_update
  on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and name like 'products/%' and public.is_store_owner())
  with check (bucket_id = 'product-images' and name like 'products/%' and public.is_store_owner());

create policy product_images_owner_delete
  on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and name like 'products/%' and public.is_store_owner());

commit;

begin;

-- Seed only confirmed prices. Every insert is conflict-safe and preserves existing owner data.
insert into public.store_settings(id,store_name,timezone,currency,phone,business_hours_start,business_hours_end,is_accepting_orders)
values(1,'NHÀ HẠT DẺ','Asia/Ho_Chi_Minh','VND','0373000300','10:00','23:00',false)
on conflict(id) do nothing;

insert into public.categories(name,slug,sort_order,is_active) values
  ('Mì cay','mi-cay',10,true),
  ('Ăn vặt','an-vat',20,true),
  ('Trà sữa','tra-sua',30,true),
  ('Trà trái cây','tra-trai-cay',40,true),
  ('Combo','combo',50,true)
on conflict(slug) do nothing;

insert into public.products(category_id,name,slug,is_active,is_combo)
select c.id, seed.name, seed.slug, seed.is_active, seed.is_combo
from (values
  ('mi-cay','Mì cay hải sản','mi-cay-hai-san',true,false),
  ('mi-cay','Mì cay bò','mi-cay-bo',true,false),
  ('mi-cay','Mì cay xúc xích','mi-cay-xuc-xich',true,false),
  ('an-vat','Khoai tây chiên','khoai-tay-chien',true,false),
  ('an-vat','Cá viên chiên','ca-vien-chien',true,false),
  ('an-vat','Phô mai que','pho-mai-que',true,false),
  ('combo','Combo 2 ly trà sữa','combo-2-ly-tra-sua',false,true),
  ('tra-sua','Trà sữa truyền thống','tra-sua-truyen-thong',false,false),
  ('tra-sua','Trà sữa socola','tra-sua-socola',false,false),
  ('tra-sua','Trà sữa matcha','tra-sua-matcha',false,false),
  ('tra-sua','Trà sữa khoai môn','tra-sua-khoai-mon',false,false),
  ('tra-sua','Hồng trà sữa','hong-tra-sua',false,false),
  ('tra-trai-cay','Trà đào cam sả','tra-dao-cam-sa',false,false)
) as seed(category_slug,name,slug,is_active,is_combo)
join public.categories c on c.slug=seed.category_slug
on conflict(slug) do nothing;

insert into public.product_variants(product_id,name,price_vnd,is_active,sort_order)
select p.id,'Mặc định',seed.price_vnd,true,0
from (values
  ('mi-cay-hai-san',45000::bigint),
  ('mi-cay-bo',42000::bigint),
  ('mi-cay-xuc-xich',38000::bigint),
  ('khoai-tay-chien',25000::bigint),
  ('ca-vien-chien',25000::bigint),
  ('pho-mai-que',30000::bigint)
) as seed(slug,price_vnd)
join public.products p on p.slug=seed.slug and not p.is_combo
on conflict(product_id,name) do nothing;

insert into public.combos(product_id,price_vnd,is_active)
select p.id,60000,false from public.products p where p.slug='combo-2-ly-tra-sua'
on conflict(product_id) do nothing;

commit;

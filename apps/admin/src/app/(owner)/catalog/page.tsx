import { getStoreOwnerClient } from "@nha-hat-de/shared/supabase/auth";
import { addProductOption,createCategory,createOptionGroup,createComboDraft,createProduct,createVariant,saveOptionGroup,saveProductOption,saveVariant,setProductActive,updateProduct,updateVariantAvailability } from "../actions";
import ComboEditor from "./combo-editor";
import { EmptyState,ErrorNotice,PageHeading,Panel } from "../components";

export default async function CatalogPage({searchParams}:{searchParams:Promise<{error?:string}>}) {
  const {error}=await searchParams;
  const db=await getStoreOwnerClient();
  const initialProducts=await db.from("products").select("id,name,slug,description,is_active,category_id,is_combo,product_variants(id,name,price_vnd,is_active,is_available,sold_out_on)").order("name");
  const legacySchema=Boolean(initialProducts.error?.message.includes("sold_out_on"));
  const legacyProducts=legacySchema?await db.from("products").select("id,name,slug,description,is_active,category_id,is_combo,product_variants(id,name,price_vnd,is_active,is_available)").order("name"):null;
  const products=legacyProducts?.data?.map(product=>({...product,product_variants:product.product_variants?.map(variant=>({...variant,sold_out_on:null}))??[]}))??initialProducts.data;
  const pe=legacyProducts?.error??initialProducts.error;
  const [{data:cats,error:ce},{data:links},{data:optionGroups},{data:options},{data:comboRows},{data:comboItems}]=await Promise.all([
    db.from("categories").select("id,name,slug,is_active,sort_order").order("sort_order"),
    db.from("product_option_groups").select("product_id,option_group_id").order("sort_order"),
    db.from("option_groups").select("id,name,min_selections,max_selections,is_active,is_required").order("name"),
    db.from("options").select("id,option_group_id,name,price_delta_vnd,is_active,sort_order").order("sort_order"),
    db.from("combos").select("product_id,price_vnd,is_active"),
    db.from("combo_items").select("combo_product_id,component_variant_id,quantity,is_selectable").order("sort_order"),
  ]);
  const groupsById=new Map((optionGroups??[]).map(group=>[group.id,group]));
  const comboById=new Map((comboRows??[]).map(combo=>[combo.product_id,combo]));
  const comboItemsById=new Map<string,NonNullable<typeof comboItems>>();
  for(const item of comboItems??[]){const rows=comboItemsById.get(item.combo_product_id)??[];rows.push(item);comboItemsById.set(item.combo_product_id,rows);}
  const allVariants=(products??[]).filter(product=>!product.is_combo).flatMap(product=>(product.product_variants??[]).filter(variant=>variant.is_active).map(variant=>({id:variant.id,name:variant.name,price_vnd:variant.price_vnd,product_name:product.name})));
  const optionsByGroup=new Map<string,NonNullable<typeof options>>();
  for(const option of options??[]){const groupOptions=optionsByGroup.get(option.option_group_id)??[];groupOptions.push(option);optionsByGroup.set(option.option_group_id,groupOptions);}
  const groupsByProduct=new Map<string,{group:NonNullable<typeof optionGroups>[number];options:NonNullable<typeof options>}[]>();
  for(const link of links??[]){const group=groupsById.get(link.option_group_id);if(!group)continue;const groups=groupsByProduct.get(link.product_id)??[];groups.push({group,options:optionsByGroup.get(group.id)??[]});groupsByProduct.set(link.product_id,groups);}
  const storeDate=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Ho_Chi_Minh"}).format(new Date());

  return <>
    <PageHeading eyebrow="CATALOG CHUNG" title="Thực đơn" description="Catalog dùng chung với Customer Website; giá và lựa chọn do Owner xác nhận."/>
    <ErrorNotice message={error}/>
    <div className="split-grid">
      <Panel title="Danh mục" detail="Không tạo sẵn dữ liệu mẫu">
        <form action={createCategory} className="form-row"><label>Tên<input name="name" required/></label><label>Slug<input name="slug" required pattern="[a-z0-9-]+"/></label><button className="button primary">Thêm danh mục</button></form>
        {ce?<p className="notice error">Không đọc được danh mục.</p>:!cats?.length?<EmptyState title="Chưa có danh mục" detail="Tạo danh mục do cửa hàng xác nhận."/>:<div className="simple-list">{cats.map(c=><div key={c.id}><b>{c.name}</b><span>{c.slug} · {c.is_active?"Đang hiển thị":"Đang ẩn"}</span></div>)}</div>}
      </Panel>
      <Panel title="Thêm sản phẩm" detail="Sản phẩm và giá bắt đầu ở trạng thái ẩn">
        <form action={createProduct} className="stack-form"><label>Tên<input name="name" required/></label><label>Slug<input name="slug" pattern="[a-z0-9-]+" required/></label><label>Danh mục<select name="category"><option value="">Chưa phân loại</option>{cats?.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><div className="form-row"><label>Tên phiên bản<input name="variant" placeholder="Ví dụ: size do cửa hàng đặt tên"/></label><label>Giá bán (VNĐ)<input name="price" type="number" min="0" step="1" required/></label></div><button className="button primary">Lưu sản phẩm nháp</button></form>
      </Panel>
    </div>
    <Panel title="Tạo combo nháp" detail="Giá có thể để trống đến khi được Owner xác nhận; combo luôn bắt đầu ở trạng thái ẩn">
      <form action={createComboDraft} className="stack-form"><label>Tên combo<input name="name" maxLength={120} required/></label><label>Slug<input name="slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" required/></label><label>Danh mục<select name="category"><option value="">Chưa phân loại</option>{cats?.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Giá combo VND (để trống nếu chưa xác nhận)<input name="price" type="number" min="0" step="1"/></label><button className="button primary">Tạo combo nháp</button></form>
    </Panel>
    <Panel title="Sản phẩm, giá và tùy chọn" detail="Chỉ bật nhóm sau khi đã thêm đủ lựa chọn; sản phẩm mới luôn ẩn">
      {pe?<p className="notice error">Không đọc được catalog. Kiểm tra schema Supabase.</p>:!products?.length?<EmptyState title="Catalog trống" detail="Nhập sản phẩm và giá do Owner xác nhận."/>:<div className="product-grid">{products.map(product=>{
        const productGroups=groupsByProduct.get(product.id)??[];
        return <article className="product-card" key={product.id}>
          <div className="product-card-top"><h3>{product.name}</h3><span className={`status-pill ${product.is_active?"active":"paused"}`}>{product.is_active?"Đang bán":"Đang ẩn"}</span></div>
          <p className="muted">/{product.slug}</p>
          <form action={updateProduct} className="stack-form"><input type="hidden" name="id" value={product.id}/><label>Tên<input name="name" maxLength={120} defaultValue={product.name} required/></label><label>Mô tả<textarea name="description" maxLength={2000} defaultValue={product.description??""}/></label><label>Slug<input name="slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" defaultValue={product.slug} required/></label><label>Danh mục<select name="category" defaultValue={product.category_id??""}><option value="">Chưa phân loại</option>{cats?.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><button className="button tiny">Lưu thông tin sản phẩm</button></form>
          <form action={createVariant} className="form-row"><input type="hidden" name="product" value={product.id}/><label>Phiên bản mới<input name="name" maxLength={80} required/></label><label>Giá VND<input name="price" type="number" min="0" step="1" required/></label><button className="button tiny">Thêm phiên bản nháp</button></form>
          {product.product_variants?.map(variant=>{const availableToday=variant.is_available||Boolean(variant.sold_out_on&&variant.sold_out_on<storeDate);return <div className="variant-line" key={variant.id}><form action={saveVariant} className="inline-form"><input type="hidden" name="id" value={variant.id}/><input type="hidden" name="product" value={product.id}/><label>{variant.name}<input name="price" type="number" min="0" step="1" defaultValue={variant.price_vnd}/></label><input type="hidden" name="active" value={String(!variant.is_active)}/><button className="button tiny">Lưu giá + {!variant.is_active?"bật":"ẩn"}</button></form><form action={updateVariantAvailability}><input type="hidden" name="id" value={variant.id}/><input type="hidden" name="product" value={product.id}/><input type="hidden" name="available" value={String(!availableToday)}/><button className="button tiny">{availableToday?"Đánh dấu hết hàng hôm nay":"Đánh dấu còn bán"}</button></form><small>{availableToday?"Còn bán":variant.sold_out_on===storeDate?"Hết hàng hôm nay":"Hết hàng"}</small></div>;})}
          {!product.is_combo&&<details><summary>Tùy chọn món ({productGroups.length} nhóm)</summary>
            {productGroups.map(({group,options:groupOptions})=><section className="panel" key={group.id}>
              <form action={saveOptionGroup} className="stack-form"><input type="hidden" name="product" value={product.id}/><input type="hidden" name="group" value={group.id}/><div className="form-row"><label>Tên nhóm<input name="name" defaultValue={group.name} required/></label><label>Chọn tối thiểu<input name="min" type="number" min="0" max="20" defaultValue={group.min_selections} required/></label><label>Tối đa<input name="max" type="number" min="1" max="20" defaultValue={group.max_selections} required/></label></div><input type="hidden" name="active" value={String(!group.is_active)}/><button className="button tiny">{group.is_active?"Tạm ẩn nhóm":"Lưu và bật nhóm"}</button></form>
              {groupOptions.map(option=><form action={saveProductOption} className="variant-line" key={option.id}><input type="hidden" name="product" value={product.id}/><input type="hidden" name="group" value={group.id}/><input type="hidden" name="option" value={option.id}/><label>{option.is_active?"Lựa chọn":"Đang ẩn"}<input name="name" defaultValue={option.name} required/></label><label>Phụ thu VND<input name="price" type="number" min="0" step="1" defaultValue={option.price_delta_vnd} required/></label><input type="hidden" name="active" value={String(!option.is_active)}/><button className="button tiny">Lưu + {option.is_active?"ẩn":"bật"}</button></form>)}
              <form action={addProductOption} className="form-row"><input type="hidden" name="product" value={product.id}/><input type="hidden" name="group" value={group.id}/><label>Tên lựa chọn<input name="name" required/></label><label>Phụ thu VND<input name="price" type="number" min="0" step="1" defaultValue="0" required/></label><button className="button secondary tiny">Thêm lựa chọn</button></form>
            </section>)}
            <form action={createOptionGroup} className="stack-form"><input type="hidden" name="product" value={product.id}/><label>Tên nhóm mới<input name="name" placeholder="Ví dụ: Độ cay" required/></label><div className="form-row"><label>Chọn tối thiểu<input name="min" type="number" min="0" max="20" defaultValue="0" required/></label><label>Tối đa<input name="max" type="number" min="1" max="20" defaultValue="1" required/></label></div><button className="button secondary tiny">Thêm nhóm tùy chọn</button></form>
          </details>}
          {product.is_combo&&(()=>{const combo=comboById.get(product.id);return combo?<><p className="muted">{combo.is_active?"Đang bán":"Đang ẩn"} · {combo.price_vnd==null?"Chưa có giá":String(Number(combo.price_vnd).toLocaleString("vi-VN")+" ₫")}</p><ComboEditor productId={product.id} price={combo.price_vnd} active={combo.is_active} variants={allVariants} components={(comboItemsById.get(product.id)??[]).map(item=>({variant_id:item.component_variant_id,quantity:item.quantity}))}/></>:<p className="notice error">Thiếu cấu hình combo trong database.</p>})()}
          {!product.is_combo&&<form action={setProductActive}><input type="hidden" name="id" value={product.id}/><input type="hidden" name="active" value={String(!product.is_active)}/><button className="button secondary tiny">{product.is_active?"Tạm ẩn sản phẩm":"Bật bán"}</button></form>}
        </article>;
      })}</div>}
    </Panel>

  </>;
}

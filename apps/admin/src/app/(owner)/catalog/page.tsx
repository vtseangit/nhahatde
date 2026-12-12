import Image from "next/image";
import { getStoreOwnerClient } from "@nha-hat-de/shared/supabase/auth";
import {
  addProductOption,
  createCategory,
  createOptionGroup,
  createComboDraft,
  createProduct,
  createVariant,
  saveOptionGroup,
  saveProductOption,
  saveVariant,
  setProductActive,
  updateProduct,
  updateVariantAvailability,
} from "../actions";
import ComboEditor from "./combo-editor";
import ProductImageInput from "./product-image-input";
import CategoryNameInput from "./category-name-input";
import { EmptyState, ErrorNotice, PageHeading, Panel, formatVnd } from "../components";

type CatalogSearch = { error?: string; saved?: string; q?: string; category?: string; status?: string };

export default async function CatalogPage({ searchParams }: { searchParams: Promise<CatalogSearch> }) {
  const params = await searchParams;
  const db = await getStoreOwnerClient();
  const initialProducts = await db
    .from("products")
    .select("id,name,slug,description,image_path,is_active,category_id,is_combo,product_variants(id,name,price_vnd,is_active,is_available,sold_out_on)")
    .order("name");
  const legacySchema = Boolean(initialProducts.error?.message.includes("sold_out_on"));
  const legacyProducts = legacySchema
    ? await db
        .from("products")
        .select("id,name,slug,description,image_path,is_active,category_id,is_combo,product_variants(id,name,price_vnd,is_active,is_available)")
        .order("name")
    : null;
  const products =
    legacyProducts?.data?.map((product) => ({
      ...product,
      product_variants: product.product_variants?.map((variant) => ({ ...variant, sold_out_on: null })) ?? [],
    })) ?? initialProducts.data;
  const productError = legacyProducts?.error ?? initialProducts.error;
  const [{ data: categories, error: categoryError }, { data: links }, { data: optionGroups }, { data: options }, { data: comboRows }, { data: comboItems }] = await Promise.all([
    db.from("categories").select("id,name,slug,is_active,sort_order").order("sort_order"),
    db.from("product_option_groups").select("product_id,option_group_id").order("sort_order"),
    db.from("option_groups").select("id,name,min_selections,max_selections,is_active,is_required").order("name"),
    db.from("options").select("id,option_group_id,name,price_delta_vnd,is_active,sort_order").order("sort_order"),
    db.from("combos").select("product_id,price_vnd,is_active"),
    db.from("combo_items").select("combo_product_id,component_variant_id,quantity,is_selectable").order("sort_order"),
  ]);

  const groupById = new Map((optionGroups ?? []).map((group) => [group.id, group]));
  const combosById = new Map((comboRows ?? []).map((combo) => [combo.product_id, combo]));
  const comboItemsById = new Map<string, NonNullable<typeof comboItems>>();
  for (const item of comboItems ?? []) {
    const rows = comboItemsById.get(item.combo_product_id) ?? [];
    rows.push(item);
    comboItemsById.set(item.combo_product_id, rows);
  }
  const variantsForCombos = (products ?? [])
    .filter((product) => !product.is_combo)
    .flatMap((product) =>
      (product.product_variants ?? [])
        .filter((variant) => variant.is_active)
        .map((variant) => ({ id: variant.id, name: variant.name, price_vnd: variant.price_vnd, product_name: product.name })),
    );
  const optionsByGroup = new Map<string, NonNullable<typeof options>>();
  for (const option of options ?? []) {
    const rows = optionsByGroup.get(option.option_group_id) ?? [];
    rows.push(option);
    optionsByGroup.set(option.option_group_id, rows);
  }
  const groupsByProduct = new Map<string, { group: NonNullable<typeof optionGroups>[number]; options: NonNullable<typeof options> }[]>();
  for (const link of links ?? []) {
    const group = groupById.get(link.option_group_id);
    if (!group) continue;
    const rows = groupsByProduct.get(link.product_id) ?? [];
    rows.push({ group, options: optionsByGroup.get(group.id) ?? [] });
    groupsByProduct.set(link.product_id, rows);
  }

  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  const query = params.q?.trim().toLocaleLowerCase("vi") ?? "";
  const selectedCategory = params.category ?? "";
  const selectedStatus = params.status ?? "all";
  const filteredProducts = (products ?? []).filter((product) => {
    const textMatch = !query || `${product.name} ${product.slug} ${product.description ?? ""}`.toLocaleLowerCase("vi").includes(query);
    const categoryMatch = !selectedCategory || product.category_id === selectedCategory;
    const availableVariants = (product.product_variants ?? []).filter((variant) => variant.is_active);
    const soldOut = availableVariants.length > 0 && availableVariants.every(
      (variant) => !variant.is_available && variant.sold_out_on === today,
    );
    const statusMatch =
      selectedStatus === "all" ||
      (selectedStatus === "active" && product.is_active && !soldOut) ||
      (selectedStatus === "hidden" && !product.is_active) ||
      (selectedStatus === "sold_out" && soldOut);
    return textMatch && categoryMatch && statusMatch;
  });

  return (
    <>
      <PageHeading
        eyebrow="THỰC ĐƠN"
        title="Quản lý món"
        description="Thêm món, giá và ảnh một lần; thông tin sẽ dùng chung với trang đặt món."
      />
      <ErrorNotice message={params.error} />
      {params.saved === "created" && <div className="notice success" role="status">Đã tạo món nháp. Kiểm tra ảnh và thông tin rồi bấm “Mở bán”.</div>}
      {params.saved === "updated" && <div className="notice success" role="status">Đã lưu thông tin món và ảnh.</div>}

      <Panel title="Thêm món mới" detail="Ảnh sẽ tự tối ưu và hiện trong menu khách. Món mới được lưu ở trạng thái ẩn để bạn kiểm tra trước khi mở bán.">
        <form action={createProduct} className="catalog-create-form">
          <ProductImageInput />
          <div className="catalog-create-fields">
            <label>Tên món<input name="name" maxLength={120} placeholder="Ví dụ: Trà đào cam sả" required /></label>
            <label>Danh mục<select name="category"><option value="">Chưa phân loại</option>{categories?.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
            <div className="form-row">
              <label>Giá bán<input name="price" type="number" min="0" step="1" placeholder="VNĐ" required /></label>
              <label>Tên phiên bản<input name="variant" maxLength={80} placeholder="Mặc định" /></label>
            </div>
            <details className="catalog-advanced">
              <summary>Tùy chọn thêm <span>Tên đường dẫn và ảnh không bắt buộc</span></summary>
              <label>Slug (tự tạo nếu để trống)<input name="slug" maxLength={120} pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="tu-dong-tao-tu-ten-mon" /></label>
            </details>
            <button className="button primary">Tạo món nháp</button>
          </div>
        </form>
      </Panel>

      <div className="catalog-utility-grid">
        <details className="panel catalog-utility">
          <summary><span><b>Danh mục</b><small>{categories?.length ?? 0} danh mục · thêm hoặc xem danh sách</small></span><span className="catalog-chevron">⌄</span></summary>
          <form action={createCategory} className="form-row">
            <CategoryNameInput />
            <button className="button secondary">Thêm</button>
          </form>
          {categoryError ? <p className="notice error">Không tải được danh mục.</p> : <div className="catalog-category-list">{categories?.map((category) => <span key={category.id}>{category.name}<small>{category.is_active ? "Đang hiện" : "Đang ẩn"}</small></span>)}</div>}
        </details>
        <details className="panel catalog-utility">
          <summary><span><b>Tạo combo</b><small>Gộp nhiều món thành một lựa chọn</small></span><span className="catalog-chevron">⌄</span></summary>
          <form action={createComboDraft} className="stack-form">
            <label>Tên combo<input name="name" maxLength={120} required /></label>
            <label>Slug<input name="slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" required /></label>
            <label>Danh mục<select name="category"><option value="">Chưa phân loại</option>{categories?.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
            <label>Giá combo VND (có thể bổ sung sau)<input name="price" type="number" min="0" step="1" /></label>
            <button className="button secondary">Tạo combo nháp</button>
          </form>
        </details>
      </div>

      <Panel title={`Thực đơn (${filteredProducts.length})`} detail="Tìm món nhanh, xem trạng thái và chỉ mở cài đặt khi cần.">
        <form action="/catalog" className="catalog-filters">
          <label>Tìm món<input name="q" defaultValue={params.q} placeholder="Tên món hoặc mô tả" /></label>
          <label>Danh mục<select name="category" defaultValue={selectedCategory}><option value="">Tất cả danh mục</option>{categories?.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
          <label>Trạng thái<select name="status" defaultValue={selectedStatus}><option value="all">Tất cả</option><option value="active">Đang bán</option><option value="hidden">Đang ẩn</option><option value="sold_out">Hết hàng hôm nay</option></select></label>
          <button className="button secondary">Lọc</button>
          {(query || selectedCategory || selectedStatus !== "all") && <a className="catalog-clear-filter" href="/catalog">Xóa lọc</a>}
        </form>
        {productError ? <p className="notice error">Không đọc được thực đơn. Kiểm tra kết nối Supabase.</p> : !products?.length ? <EmptyState title="Chưa có món" detail="Thêm món ở phía trên để bắt đầu xây dựng thực đơn." /> : !filteredProducts.length ? <EmptyState title="Không tìm thấy món" detail="Thử đổi từ khóa hoặc bộ lọc." /> : (
          <div className="catalog-list">
            {filteredProducts.map((product) => {
              const productGroups = groupsByProduct.get(product.id) ?? [];
              const categoryName = categories?.find((category) => category.id === product.category_id)?.name ?? "Chưa phân loại";
              const imagePath = product.image_path;
              const imageUrl = imagePath?.startsWith("product-images/")
                ? db.storage.from("product-images").getPublicUrl(imagePath.slice("product-images/".length)).data.publicUrl
                : imagePath?.startsWith("https://") ? imagePath : null;
              const productVariants = product.product_variants ?? [];
              return (
                <article className="catalog-item" key={product.id}>
                  <div className="catalog-item-summary">
                    <div className="catalog-item-photo">
                      {imageUrl ? <Image src={imageUrl} alt={product.name} width={76} height={76} unoptimized /> : <span>🍽️</span>}
                    </div>
                    <div className="catalog-item-main">
                      <div className="catalog-item-title">
                        <h3>{product.name}</h3>
                        {!product.is_combo ? <form action={setProductActive} className="catalog-status-form">
                          <input type="hidden" name="id" value={product.id} />
                          <input type="hidden" name="active" value={String(!product.is_active)} />
                          <button className={`status-pill catalog-status-toggle ${product.is_active ? "active" : "paused"}`} aria-label={product.is_active ? `Ẩn ${product.name}` : `Mở bán ${product.name}`}>{product.is_active ? "Đang bán" : "Đang ẩn"}</button>
                        </form> : <span className={`status-pill ${product.is_active ? "active" : "paused"}`}>{product.is_active ? "Đang bán" : "Đang ẩn"}</span>}
                      </div>
                      <p>{categoryName}{product.is_combo ? " · Combo" : ""}</p>
                      {product.is_combo && <strong>{combosById.get(product.id)?.price_vnd == null ? "Chưa có giá combo" : `Giá combo: ${formatVnd(Number(combosById.get(product.id)?.price_vnd))}`}</strong>}
                    </div>
                  </div>

                  {!product.is_combo && productVariants.length > 0 && <div className="catalog-variants">
                    {productVariants.map((variant) => {
                      const availableToday = variant.is_available || Boolean(variant.sold_out_on && variant.sold_out_on < today);
                      const isSoldOutToday = !variant.is_available && variant.sold_out_on === today;
                      return <div className="catalog-variant" key={variant.id}>
                        <form action={saveVariant} className="catalog-variant-price">
                          <input type="hidden" name="id" value={variant.id} />
                          <input type="hidden" name="product" value={product.id} />
                          <input type="hidden" name="name" value={variant.name} />
                          <input type="hidden" name="active" value={String(variant.is_active)} />
                          <label aria-label={`Giá bán ${variant.name}`}><span className="catalog-variant-name">{variant.name.trim().toLocaleLowerCase("vi") === "mặc định" ? "" : variant.name}</span><input name="price" type="number" min="0" step="1" defaultValue={variant.price_vnd} /></label>
                          <button className="button tiny secondary">Lưu giá</button>
                        </form>
                        <form action={saveVariant} className="catalog-variant-status">
                          <input type="hidden" name="id" value={variant.id} />
                          <input type="hidden" name="product" value={product.id} />
                          <input type="hidden" name="name" value={variant.name} />
                          <input type="hidden" name="price" value={variant.price_vnd} />
                          <input type="hidden" name="active" value={String(!variant.is_active)} />
                          <button className={`status-pill catalog-status-toggle ${variant.is_active ? "active" : "paused"}`} aria-label={variant.is_active ? `Ẩn phiên bản ${variant.name}` : `Bật phiên bản ${variant.name}`}>{variant.is_active ? "Phiên bản đang bán" : "Bật phiên bản"}</button>
                        </form>
                        <form action={updateVariantAvailability}>
                          <input type="hidden" name="id" value={variant.id} />
                          <input type="hidden" name="product" value={product.id} />
                          <input type="hidden" name="available" value={String(!availableToday)} />
                          <button className={`catalog-availability ${!availableToday ? "sold-out" : ""}`}>{availableToday ? "Còn bán · Đánh dấu hết" : isSoldOutToday ? "Hết hàng hôm nay · Đánh dấu còn" : "Đang hết hàng · Bật lại"}</button>
                        </form>
                      </div>;
                    })}
                  </div>}

                  <div className="catalog-item-tools">
                    <details>
                      <summary>Thông tin món, ảnh và phiên bản</summary>
                      <form action={updateProduct} className="catalog-edit-form">
                        <input type="hidden" name="id" value={product.id} />
                        <ProductImageInput initialPreview={imageUrl} />
                        <div className="stack-form">
                          <label>Tên món<input name="name" maxLength={120} defaultValue={product.name} required /></label>
                          <label>Mô tả<textarea name="description" maxLength={2000} defaultValue={product.description ?? ""} /></label>
                          <label>Slug<input name="slug" maxLength={120} pattern="[a-z0-9]+(-[a-z0-9]+)*" defaultValue={product.slug} required /></label>
                          <label>Danh mục<select name="category" defaultValue={product.category_id ?? ""}><option value="">Chưa phân loại</option>{categories?.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
                          <button className="button secondary">Lưu thông tin và ảnh</button>
                        </div>
                      </form>
                      {!product.is_combo && <form action={createVariant} className="form-row catalog-add-variant">
                        <input type="hidden" name="product" value={product.id} />
                        <label>Thêm phiên bản/size<input name="name" maxLength={80} placeholder="Ví dụ: Size lớn" required /></label>
                        <label>Giá VND<input name="price" type="number" min="0" step="1" required /></label>
                        <button className="button tiny secondary">Thêm giá</button>
                      </form>}
                    </details>

                    {!product.is_combo ? <details>
                      <summary>Tùy chọn món <span>{productGroups.length} nhóm</span></summary>
                      {productGroups.map(({ group, options: groupOptions }) => <section className="catalog-option-group" key={group.id}>
                        <form action={saveOptionGroup} className="stack-form">
                          <input type="hidden" name="product" value={product.id} />
                          <input type="hidden" name="group" value={group.id} />
                          <div className="form-row">
                            <label>Tên nhóm<input name="name" defaultValue={group.name} required /></label>
                            <label>Ít nhất<input name="min" type="number" min="0" max="20" defaultValue={group.min_selections} required /></label>
                            <label>Nhiều nhất<input name="max" type="number" min="1" max="20" defaultValue={group.max_selections} required /></label>
                          </div>
                          <input type="hidden" name="active" value={String(!group.is_active)} />
                          <button className="button tiny secondary">{group.is_active ? "Tạm ẩn nhóm" : "Lưu và bật nhóm"}</button>
                        </form>
                        {groupOptions.map((option) => <form action={saveProductOption} className="catalog-option-row" key={option.id}>
                          <input type="hidden" name="product" value={product.id} />
                          <input type="hidden" name="group" value={group.id} />
                          <input type="hidden" name="option" value={option.id} />
                          <label>{option.is_active ? "Lựa chọn" : "Đang ẩn"}<input name="name" defaultValue={option.name} required /></label>
                          <label>Phụ thu VND<input name="price" type="number" min="0" step="1" defaultValue={option.price_delta_vnd} required /></label>
                          <input type="hidden" name="active" value={String(!option.is_active)} />
                          <button className="button tiny secondary">Lưu · {option.is_active ? "Ẩn" : "Bật"}</button>
                        </form>)}
                        <form action={addProductOption} className="catalog-option-row">
                          <input type="hidden" name="product" value={product.id} />
                          <input type="hidden" name="group" value={group.id} />
                          <label>Thêm lựa chọn<input name="name" required /></label>
                          <label>Phụ thu VND<input name="price" type="number" min="0" step="1" defaultValue="0" required /></label>
                          <button className="button tiny secondary">Thêm</button>
                        </form>
                      </section>)}
                      <form action={createOptionGroup} className="catalog-new-group">
                        <input type="hidden" name="product" value={product.id} />
                        <label>Tạo nhóm (đường, độ cay...)<input name="name" placeholder="Tên nhóm tùy chọn" required /></label>
                        <label>Ít nhất<input name="min" type="number" min="0" max="20" defaultValue="0" required /></label>
                        <label>Nhiều nhất<input name="max" type="number" min="1" max="20" defaultValue="1" required /></label>
                        <button className="button tiny secondary">Tạo nhóm</button>
                      </form>
                    </details> : <details>
                      <summary>Thành phần combo</summary>
                      {(() => {
                        const combo = combosById.get(product.id);
                        return combo ? <ComboEditor productId={product.id} price={combo.price_vnd} active={combo.is_active} variants={variantsForCombos} components={(comboItemsById.get(product.id) ?? []).map((item) => ({ variant_id: item.component_variant_id, quantity: item.quantity }))} /> : <p className="notice error">Thiếu cấu hình combo trong database.</p>;
                      })()}
                    </details>}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </Panel>
    </>
  );
}

import { createSupabaseBrowserClient } from "@nha-hat-de/shared/supabase/client";

export type CatalogCategory = {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
};

export type CatalogOption = {
  id: string;
  name: string;
  priceDeltaVnd: number;
};

export type CatalogOptionGroup = {
  id: string;
  name: string;
  minSelections: number;
  maxSelections: number;
  required: boolean;
  options: CatalogOption[];
};

export type CatalogVariant = {
  id: string;
  name: string;
  priceVnd: number;
  sortOrder: number;
  isAvailable: boolean;
  soldOutOn: string | null;
};

export type ComboComponent = { productName:string; variantName:string; quantity:number };
export type CatalogProduct = {
  id: string;
  categoryId: string | null;
  name: string;
  slug: string;
  description: string | null;
  imagePath: string | null;
  isCombo: boolean;
  comboPriceVnd: number | null;
  comboHasSelectableItems: boolean;
  comboComponents: ComboComponent[];
  variants: CatalogVariant[];
  optionGroups: CatalogOptionGroup[];
};

export type PublicCatalog = {
  storeName: string;
  storeAddress: string | null;
  categories: CatalogCategory[];
  products: CatalogProduct[];
};

type CategoryRow = { id: string; name: string; slug: string; sort_order: number };
type ProductRow = {
  id: string;
  category_id: string | null;
  name: string;
  slug: string;
  description: string | null;
  image_path: string | null;
  is_combo: boolean;
};
type VariantRow = { id: string; product_id: string; name: string; price_vnd: number | string; sort_order: number; is_available: boolean; sold_out_on?: string | null };
type LinkRow = { product_id: string; option_group_id: string; sort_order: number };
type GroupRow = {
  id: string;
  name: string;
  min_selections: number;
  max_selections: number;
  is_required: boolean;
};
type OptionRow = { id: string; option_group_id: string; name: string; price_delta_vnd: number | string; sort_order: number };
type ComboRow = { product_id: string; price_vnd: number | string | null };
type ComboItemRow = { combo_product_id:string; is_selectable:boolean; quantity:number; product_variants:{name:string;products:{name:string}|{name:string}[]}|{name:string;products:{name:string}|{name:string}[]}[] };
type StoreRow = { store_name:string; address:string|null };

export class CatalogLoadError extends Error {
  constructor(message: string, readonly kind: "schema" | "network" | "unknown") {
    super(message);
    this.name = "CatalogLoadError";
  }
}

function throwCatalogError(error: { code?: string; message?: string }): never {
  if (error.code === "PGRST205" || error.code === "42P01") {
    throw new CatalogLoadError(
      "Menu chưa được triển khai trên Supabase. Chưa có dữ liệu mẫu nào được thay thế.",
      "schema",
    );
  }

  if (!error.code && /fetch|network|load failed/i.test(error.message ?? "")) {
    throw new CatalogLoadError(
      "Không kết nối được máy chủ menu. Kiểm tra mạng rồi thử tải lại.",
      "network",
    );
  }

  throw new CatalogLoadError(
    "Không thể tải menu theo quyền truy cập công khai hiện tại.",
    "unknown",
  );
}

export async function loadPublicCatalog(): Promise<PublicCatalog> {
  const supabase = createSupabaseBrowserClient();
  const [storeResult, categoryResult, productResult] = await Promise.all([
    supabase.from("storefront_settings").select("store_name,address").maybeSingle(),
    supabase
      .from("categories")
      .select("id,name,slug,sort_order")
      .eq("is_active", true)
      .order("sort_order")
      .returns<CategoryRow[]>(),
    supabase
      .from("products")
      .select("id,category_id,name,slug,description,image_path,is_combo")
      .eq("is_active", true)
      .order("name")
      .returns<ProductRow[]>(),
  ]);

  if (storeResult.error) throwCatalogError(storeResult.error);
  if (categoryResult.error) throwCatalogError(categoryResult.error);
  if (productResult.error) throwCatalogError(productResult.error);

  const products = productResult.data ?? [];
  const productIds = products.map((product) => product.id);
  const standardProductIds = products.filter((product) => !product.is_combo).map((product) => product.id);
  const comboProductIds = products.filter((product) => product.is_combo).map((product) => product.id);

  const [variantResult, linkResult, comboResult, comboItemResult] = await Promise.all([
    standardProductIds.length
      ? supabase
          .from("product_variants")
      .select("id,product_id,name,price_vnd,sort_order,is_available,sold_out_on")
          .in("product_id", standardProductIds)
          .eq("is_active", true)
          .order("sort_order")
          .returns<VariantRow[]>()
      : Promise.resolve({ data: [] as VariantRow[], error: null }),
    productIds.length
      ? supabase
          .from("product_option_groups")
          .select("product_id,option_group_id,sort_order")
          .in("product_id", productIds)
          .order("sort_order")
          .returns<LinkRow[]>()
      : Promise.resolve({ data: [] as LinkRow[], error: null }),
    comboProductIds.length
      ? supabase
          .from("combos")
          .select("product_id,price_vnd")
          .in("product_id", comboProductIds)
          .eq("is_active", true)
          .returns<ComboRow[]>()
      : Promise.resolve({ data: [] as ComboRow[], error: null }),
    comboProductIds.length
      ? supabase
          .from("combo_items")
          .select("combo_product_id,is_selectable,quantity,product_variants(name,products(name))")
          .in("combo_product_id", comboProductIds)
          .returns<ComboItemRow[]>()
      : Promise.resolve({ data: [] as ComboItemRow[], error: null }),
  ]);

  // Production may still be on the earlier schema while the rolling release
  // is being applied. In that schema, active variants are the sellability
  // switch; retry without the newer availability column until migration 011.
  const compatibleVariantResult = variantResult.error && standardProductIds.length
    ? await supabase
        .from("product_variants")
        .select("id,product_id,name,price_vnd,sort_order,is_available")
        .in("product_id", standardProductIds)
        .eq("is_active", true)
        .order("sort_order")
        .returns<Omit<VariantRow, "sold_out_on">[]>()
    : variantResult;

  if (compatibleVariantResult.error) throwCatalogError(compatibleVariantResult.error);
  if (linkResult.error) throwCatalogError(linkResult.error);
  if (comboResult.error) throwCatalogError(comboResult.error);
  if (comboItemResult.error) throwCatalogError(comboItemResult.error);

  const links = linkResult.data ?? [];
  const groupIds = [...new Set(links.map((link) => link.option_group_id))];
  const [groupResult, optionResult] = groupIds.length
    ? await Promise.all([
        supabase
          .from("option_groups")
          .select("id,name,min_selections,max_selections,is_required")
          .in("id", groupIds)
          .eq("is_active", true)
          .returns<GroupRow[]>(),
        supabase
          .from("options")
          .select("id,option_group_id,name,price_delta_vnd,sort_order")
          .in("option_group_id", groupIds)
          .eq("is_active", true)
          .order("sort_order")
          .returns<OptionRow[]>(),
      ])
    : [
        { data: [] as GroupRow[], error: null },
        { data: [] as OptionRow[], error: null },
      ];

  if (groupResult.error) throwCatalogError(groupResult.error);
  if (optionResult.error) throwCatalogError(optionResult.error);

  const variantsByProduct = new Map<string, CatalogVariant[]>();
  const storeDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  for (const variant of compatibleVariantResult.data ?? []) {
    const list = variantsByProduct.get(variant.product_id) ?? [];
    list.push({
      id: variant.id,
      name: variant.name,
      priceVnd: Number(variant.price_vnd),
      sortOrder: variant.sort_order,
      isAvailable: ("is_available" in variant ? variant.is_available : true) || ("sold_out_on" in variant && Boolean(variant.sold_out_on && variant.sold_out_on < storeDate)),
      soldOutOn: "sold_out_on" in variant ? variant.sold_out_on ?? null : null,
    });
    variantsByProduct.set(variant.product_id, list);
  }

  const optionsByGroup = new Map<string, CatalogOption[]>();
  for (const option of optionResult.data ?? []) {
    const list = optionsByGroup.get(option.option_group_id) ?? [];
    list.push({
      id: option.id,
      name: option.name,
      priceDeltaVnd: Number(option.price_delta_vnd),
    });
    optionsByGroup.set(option.option_group_id, list);
  }

  const groupsById = new Map(
    (groupResult.data ?? []).map((group) => [group.id, group]),
  );
  const groupsByProduct = new Map<string, CatalogOptionGroup[]>();
  for (const link of links) {
    const group = groupsById.get(link.option_group_id);
    if (!group) continue;
    const options = optionsByGroup.get(group.id) ?? [];
    const list = groupsByProduct.get(link.product_id) ?? [];
    list.push({
      id: group.id,
      name: group.name,
      minSelections: group.min_selections,
      maxSelections: group.max_selections,
      required: group.is_required,
      options,
    });
    groupsByProduct.set(link.product_id, list);
  }

  const combosById = new Map(
    (comboResult.data ?? []).map((combo) => [combo.product_id, combo.price_vnd===null?null:Number(combo.price_vnd)]),
  );
  const comboComponentsById = new Map<string,ComboComponent[]>();
  for(const item of comboItemResult.data??[]){
    const variant=Array.isArray(item.product_variants)?item.product_variants[0]:item.product_variants;
    const product=variant?(Array.isArray(variant.products)?variant.products[0]:variant.products):null;
    if(!variant||!product)continue;
    const rows=comboComponentsById.get(item.combo_product_id)??[];
    rows.push({productName:product.name,variantName:variant.name,quantity:item.quantity});
    comboComponentsById.set(item.combo_product_id,rows);
  }
  const selectableCombos = new Set(
    (comboItemResult.data ?? []).filter(item=>item.is_selectable).map(item=>item.combo_product_id),
  );
  return {
    storeName: (storeResult.data as StoreRow | null)?.store_name?.trim() || "NHÀ HẠT DẺ",
    storeAddress:(storeResult.data as StoreRow|null)?.address?.trim()||null,
    categories: (categoryResult.data ?? []).map((category) => ({
      id: category.id,
      name: category.name,
      slug: category.slug,
      sortOrder: category.sort_order,
    })),
    products: products.map((product) => ({
      id: product.id,
      categoryId: product.category_id,
      name: product.name,
      slug: product.slug,
      description: product.description,
      imagePath: product.image_path,
      isCombo: product.is_combo,
      comboPriceVnd: combosById.get(product.id) ?? null,
      comboHasSelectableItems: selectableCombos.has(product.id)||(comboComponentsById.get(product.id)?.length??0)===0,
      variants: variantsByProduct.get(product.id) ?? [],
      optionGroups: groupsByProduct.get(product.id) ?? [],
      comboComponents:comboComponentsById.get(product.id)??[],
    })).filter((product) => product.isCombo ? product.comboPriceVnd !== null && !product.comboHasSelectableItems : product.variants.length > 0),
  };
}

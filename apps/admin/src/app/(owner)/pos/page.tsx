import { getStoreOwnerPageClient as getStoreOwnerClient } from "@/lib/owner-page";
import { ErrorNotice, PageHeading, Panel, formatVnd } from "../components";
import PosForm from "./pos-form";

export default async function PosPage({ searchParams }: { searchParams: Promise<{ error?: string; order?: string; total?: string }> }) {
  const { error, order, total } = await searchParams;
  const db = await getStoreOwnerClient();
  const [{ data: openSessions }] = await Promise.all([
    db.from("table_sessions").select("id,opened_at,table_session_tables(table_id,unlinked_at,dining_tables(name))").eq("status", "open").order("opened_at"),
  ]);
  const variantQuery = () => db.from("product_variants").select("id,name,price_vnd,is_available,sold_out_on,products!inner(name,is_active,category_id)").eq("is_active", true).eq("products.is_active", true).order("name");
  const initialVariants = await variantQuery();
  const legacySchema = Boolean(initialVariants.error?.message.includes("sold_out_on"));
  const legacyVariants = legacySchema
    ? await db.from("product_variants").select("id,name,price_vnd,is_available,products!inner(name,is_active,category_id)").eq("is_active", true).eq("products.is_active", true).order("name")
    : null;
  const variants = legacyVariants?.data?.map((variant) => ({ ...variant, sold_out_on: null })) ?? initialVariants.data;
  const variantError = legacyVariants?.error ?? initialVariants.error;
  const storeDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  const availableVariants = (variants ?? []).filter((variant) => variant.is_available || Boolean(variant.sold_out_on && variant.sold_out_on < storeDate));
  const categoryIds = [...new Set(availableVariants.map((variant) => {
    const product = Array.isArray(variant.products) ? variant.products[0] : variant.products;
    return product?.category_id;
  }).filter((id): id is string => Boolean(id)))];
  const { data: categories } = categoryIds.length
    ? await db.from("categories").select("id,name").in("id", categoryIds)
    : { data: [] };
  const categoryNames = new Map((categories ?? []).map((category) => [category.id, category.name]));
  const catalogVariants = availableVariants.map((variant) => {
    const product = Array.isArray(variant.products) ? variant.products[0] : variant.products;
    return { ...variant, products: product ? { ...product, category_name: categoryNames.get(product.category_id ?? "") ?? "" } : product };
  });
  const sessions = (openSessions ?? []).map((session) => ({
    id: session.id,
    label: `${session.table_session_tables.filter((table) => !table.unlinked_at).map((table) => {
      const relation = table.dining_tables;
      const diningTable = Array.isArray(relation) ? relation[0] : relation;
      return diningTable?.name?.trim() || null;
    }).filter((name): name is string => Boolean(name)).join(", ") || `Phiên bàn ${session.id.slice(0, 6)}`} · ${new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(session.opened_at))}`,
  }));
  return <><PageHeading eyebrow="ĐIỂM BÁN HÀNG" title="Bán hàng POS" description="Đơn được định giá và kiểm tra trạng thái còn bán bởi backend."/><ErrorNotice message={error}/>{order && <div className="notice success">Đã tạo đơn #{order}{total ? ` · ${formatVnd(Number(total))}` : ""}. Mở mục Đơn hàng để theo dõi.</div>}<div className="split-grid"><Panel title="Tạo đơn POS" detail="Giá và trạng thái còn bán được kiểm tra lại trong RPC"><ErrorNotice message={variantError ? "Không tải được catalog. Kiểm tra migration và quyền Owner." : undefined}/><PosForm variants={catalogVariants} sessions={sessions}/></Panel><Panel title="Thanh toán" detail="Chỉ đánh dấu đã thanh toán sau xác nhận"><div className="simple-list"><div><b>Tiền mặt</b><span>Chờ Owner xác nhận đã thu trong mục Đơn hàng</span></div><div><b>Chuyển khoản</b><span>Chờ Owner đối soát thủ công</span></div></div><div className="notice warning">Tồn kho giai đoạn đầu được quản lý bằng trạng thái còn bán/hết hàng. Recipe và ledger chỉ áp dụng khi Owner có dữ liệu thật.</div></Panel></div></>;
}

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
  return <><PageHeading eyebrow="ĐIỂM BÁN HÀNG" title="Bán hàng tại quán" description="Giá và tình trạng còn bán được kiểm tra khi tạo đơn."/><ErrorNotice message={error}/>{order && <div className="notice success">Đã tạo đơn #{order}{total ? ` · ${formatVnd(Number(total))}` : ""}. Mở mục Đơn hàng để theo dõi.</div>}<div className="split-grid"><Panel title="Tạo đơn mới" detail="Chọn món, hình thức phục vụ và cách thanh toán."><ErrorNotice message={variantError ? "Chưa tải được danh sách món. Vui lòng thử lại sau." : undefined}/><PosForm variants={catalogVariants} sessions={sessions}/></Panel><Panel title="Xác nhận thanh toán" detail="Chỉ xác nhận sau khi đã nhận hoặc đối soát tiền."><div className="simple-list"><div><b>Tiền mặt</b><span>Xác nhận đã thu trong mục Đơn hàng sau khi nhận tiền.</span></div><div><b>Chuyển khoản</b><span>Xác nhận trong mục Đơn hàng sau khi kiểm tra tiền vào tài khoản.</span></div></div><div className="notice warning">Tồn kho hiện theo trạng thái Còn bán/Hết hàng. Muốn tính giá vốn nguyên liệu, hãy khai báo định lượng và giá nhập.</div></Panel></div></>;
}

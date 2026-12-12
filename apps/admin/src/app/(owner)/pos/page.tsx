import { getStoreOwnerClient } from "@nha-hat-de/shared/supabase/auth";
import { ErrorNotice, PageHeading, Panel, formatVnd } from "../components";
import PosForm from "./pos-form";

export default async function PosPage({ searchParams }: { searchParams: Promise<{ error?: string; order?: string; total?: string }> }) {
  const { error, order, total } = await searchParams;
  const db = await getStoreOwnerClient();
  const [{ data: variants, error: variantError }, { data: openSessions }] = await Promise.all([
    db.from("product_variants").select("id,name,price_vnd,products!inner(name,is_active)").eq("is_active", true).eq("is_available",true).eq("products.is_active", true).order("name"),
    db.from("table_sessions").select("id,table_session_tables(table_id,unlinked_at,dining_tables(name))").eq("status", "open").order("opened_at"),
  ]);
  const sessions = (openSessions ?? []).map((session) => ({
    id: session.id,
    label: session.table_session_tables.filter((table) => !table.unlinked_at).map((table) => table.dining_tables?.[0]?.name ?? "Bàn").join(", ") || "Phiên bàn",
  }));
  return <><PageHeading eyebrow="ĐIỂM BÁN HÀNG" title="Bán hàng POS" description="Đơn được định giá và kiểm tra trạng thái còn bán bởi backend."/><ErrorNotice message={error}/>{order && <div className="notice success">Đã tạo đơn #{order}{total ? ` · ${formatVnd(Number(total))}` : ""}. Mở mục Đơn hàng để theo dõi.</div>}<div className="split-grid"><Panel title="Tạo đơn POS" detail="Giá và trạng thái còn bán được kiểm tra lại trong RPC"><ErrorNotice message={variantError ? "Không tải được catalog. Kiểm tra migration và quyền Owner." : undefined}/><PosForm variants={variants ?? []} sessions={sessions}/></Panel><Panel title="Thanh toán" detail="Chỉ đánh dấu đã thanh toán sau xác nhận"><div className="simple-list"><div><b>Tiền mặt</b><span>Chờ Owner xác nhận đã thu trong mục Đơn hàng</span></div><div><b>Chuyển khoản</b><span>Chờ Owner đối soát thủ công</span></div></div><div className="notice warning">Tồn kho giai đoạn đầu được quản lý bằng trạng thái còn bán/hết hàng. Recipe và ledger chỉ áp dụng khi Owner có dữ liệu thật.</div></Panel></div></>;
}

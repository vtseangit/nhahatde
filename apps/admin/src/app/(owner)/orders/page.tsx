import { getStoreOwnerPageClient as getStoreOwnerClient } from "@/lib/owner-page";
import OrdersAutoRefresh from "./orders-auto-refresh";
import OrderStatusControl, { PaymentCollectionControl } from "./order-controls";
import OrdersFilters from "./orders-filters";
import { ErrorNotice, EmptyState, PageHeading, Panel, formatVnd, dateTime, statusLabel } from "../components";

type OrderItemRow = { order_id: string; item_snapshot: unknown; quantity: number; unit_price_vnd: number; selected_options: unknown };
type OrderEventRow = { order_id: string; from_status: string | null; to_status: string; note: string | null; created_at: string };
type TableLinkRow = { session_id: string; dining_tables: { name: string } | { name: string }[] | null };

function localTodayParts() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: value("year"), month: value("month"), day: value("day") };
}
function dateText(date: Date) { return date.toISOString().slice(0, 10); }
function resolvePreset(period: string) {
  const { year, month, day } = localTodayParts();
  const today = new Date(Date.UTC(year, month - 1, day));
  const monday = new Date(today);
  monday.setUTCDate(today.getUTCDate() - ((today.getUTCDay() + 6) % 7));
  if (period === "today") return { from: dateText(today), to: dateText(today) };
  if (period === "this_week") return { from: dateText(monday), to: dateText(today) };
  if (period === "last_week") { const end = new Date(monday); end.setUTCDate(end.getUTCDate() - 1); const start = new Date(end); start.setUTCDate(start.getUTCDate() - 6); return { from: dateText(start), to: dateText(end) }; }
  if (period === "this_month") return { from: dateText(new Date(Date.UTC(year, month - 1, 1))), to: dateText(today) };
  if (period === "last_month") return { from: dateText(new Date(Date.UTC(year, month - 2, 1))), to: dateText(new Date(Date.UTC(year, month - 1, 0))) };
  return null;
}

function ordersHref(values: { view: string; status?: string; period?: string; from?: string; to?: string; place?: string; payment?: string; page?: number }) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value !== undefined && value !== "") params.set(key, String(value));
  return `/orders?${params.toString()}`;
}

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ error?: string; status?: string; from?: string; to?: string; period?: string; page?: string; view?: string; focus?: string; pulse?: string; place?: string; payment?: string }> }) {
  const { error, status, from: rawFrom, to: rawTo, period = "custom", page: rawPage, view = "active", focus, pulse = "", place: rawPlace = "all", payment: rawPayment = "all" } = await searchParams;
  const place = ["all", "table_1", "table_2", "table_3", "table_4", "takeaway"].includes(rawPlace) ? rawPlace : "all";
  const payment = ["all", "unpaid", "paid"].includes(rawPayment) ? rawPayment : "all";
  const preset = resolvePreset(period);
  const from = preset?.from ?? rawFrom ?? "", to = preset?.to ?? rawTo ?? "";
  const pageSize=100, page=Math.max(0,Math.min(10000,Number.isInteger(Number(rawPage))?Number(rawPage):0));
  const db = await getStoreOwnerClient();
  let orderQuery = db
    .from("orders")
    .select("id,order_number,channel,fulfillment,status,total_vnd,created_at,guest_name,guest_phone,guest_email,note,table_session_id,payments(id,method,status,amount_vnd,bank_transfer_snapshot)")
    .order("created_at", { ascending: false });
  if(status&&["placed","accepted","preparing","ready","completed","cancelled"].includes(status))orderQuery=orderQuery.eq("status",status as never);
  if(from&&/^\d{4}-\d{2}-\d{2}$/.test(from))orderQuery=orderQuery.gte("created_at",`${from}T00:00:00+07:00`);
  if(to&&/^\d{4}-\d{2}-\d{2}$/.test(to)){const inclusiveEnd=new Date(`${to}T00:00:00+07:00`);if(Number.isFinite(inclusiveEnd.getTime())){inclusiveEnd.setUTCDate(inclusiveEnd.getUTCDate()+1);orderQuery=orderQuery.lt("created_at",inclusiveEnd.toISOString());}}
  const { data: allOrders, error: dbError } = await orderQuery.range(0,999);
  const allSessionIds = [...new Set((allOrders ?? []).map((order) => order.table_session_id).filter(Boolean))];
  const allTableLinksResult = allSessionIds.length
    ? await db.from("table_session_tables").select("session_id,dining_tables(name)").in("session_id", allSessionIds).is("unlinked_at", null)
    : { data: [], error: null };
  const allTablesBySession = new Map<string, string[]>();
  for (const link of (allTableLinksResult.data ?? []) as TableLinkRow[]) {
    const relation = link.dining_tables;
    const table = Array.isArray(relation) ? relation[0] : relation;
    if (!table?.name) continue;
    const names = allTablesBySession.get(link.session_id) ?? [];
    names.push(table.name);
    allTablesBySession.set(link.session_id, names);
  }
  const filteredOrders = (allOrders ?? []).filter((order) => {
    if (place === "takeaway" && order.fulfillment !== "pickup") return false;
    if (place.startsWith("table_")) {
      const number = place.slice("table_".length);
      const tableName = `Bàn ${number}`;
      if (order.fulfillment !== "dine_in" || !order.table_session_id || !(allTablesBySession.get(order.table_session_id) ?? []).includes(tableName)) return false;
    }
    const paymentStatus = order.payments?.[0]?.status;
    if (payment === "paid" && paymentStatus !== "captured") return false;
    if (payment === "unpaid" && paymentStatus === "captured") return false;
    return true;
  });
  const archivedRows = filteredOrders.filter((order) => {
    const paymentStatus = order.payments?.[0]?.status;
    return (order.status === "completed" && paymentStatus === "captured") ||
      (order.status === "cancelled" && ["cancelled", "refunded"].includes(paymentStatus ?? ""));
  });
  const archivedIds = new Set(archivedRows.map((order) => order.id));
  const activeRows = filteredOrders.filter((order) => !archivedIds.has(order.id));
  const selectedRows = view === "archive" ? archivedRows : activeRows;
  const orders = selectedRows.slice(page*pageSize,page*pageSize+pageSize);
  const ids = orders?.map((order) => order.id) ?? [];
  const [itemsResult, eventsResult] = ids.length
    ? await Promise.all([
        db.from("order_items").select("order_id,item_snapshot,quantity,unit_price_vnd,selected_options").in("order_id", ids),
        db.from("order_status_events").select("order_id,from_status,to_status,note,created_at").in("order_id", ids).order("created_at", { ascending: true }),
      ])
    : [
        { data: [], error: null },
        { data: [], error: null },
      ];

  const itemsByOrder = new Map<string, OrderItemRow[]>();
  for (const item of (itemsResult.data ?? []) as OrderItemRow[]) {
    const rows = itemsByOrder.get(item.order_id) ?? [];
    rows.push(item);
    itemsByOrder.set(item.order_id, rows);
  }
  const eventsByOrder = new Map<string, OrderEventRow[]>();
  for (const event of (eventsResult.data ?? []) as OrderEventRow[]) {
    const rows = eventsByOrder.get(event.order_id) ?? [];
    rows.push(event);
    eventsByOrder.set(event.order_id, rows);
  }
  const tablesBySession = allTablesBySession;

  return <>
    <PageHeading eyebrow="VẬN HÀNH" title="Đơn hàng" description="Xem chi tiết món, xử lý đơn và xác nhận thanh toán sau khi đã nhận tiền." />
    <ErrorNotice message={error} />
    <OrdersAutoRefresh />
    {itemsResult.error || eventsResult.error || allTableLinksResult.error ? <p className="notice warning">Một phần chi tiết đơn hoặc lịch sử chưa tải được. Vui lòng tải lại trang hoặc liên hệ người quản lý hệ thống.</p> : null}
    <Panel title={view === "archive" ? "Lịch sử đơn hàng" : "Đơn cần xử lý"} detail={view === "archive" ? "Các đơn đã hoàn tất và thanh toán hoặc đã hủy." : "Đơn mới, chưa hoàn tất hoặc còn khoản chưa thanh toán sẽ ở đây."}>
      <div className="order-view-tabs">
        <a className={view !== "archive" ? "active" : ""} href={ordersHref({ view: "active", status, period, from: rawFrom, to: rawTo, place, payment, page: 0 })}>Cần xử lý <b>{activeRows.length}</b></a>
        <a className={view === "archive" ? "active" : ""} href={ordersHref({ view: "archive", status, period, from: rawFrom, to: rawTo, place, payment, page: 0 })}>Lịch sử <b>{archivedRows.length}</b></a>
      </div>
      <OrdersFilters key={[status ?? "", period, from, to, place, payment].join(":")} status={status??""} period={period} from={from} to={to} view={view === "archive" ? "archive" : "active"} place={place} payment={payment} />
      {dbError ? <p className="notice error">Chưa tải được danh sách đơn hàng. Vui lòng thử lại sau.</p> : !orders.length ? <EmptyState title={view === "archive" ? "Chưa có đơn cũ" : "Không có đơn cần xử lý"} detail={view === "archive" ? "Đơn đã hoàn tất sẽ được lưu tại đây." : "Đơn mới hoặc còn việc cần làm sẽ xuất hiện tại đây."} /> : <div className="table-scroll"><table>
        <thead><tr><th>Đơn / món</th><th>Khách</th><th>Phục vụ</th><th>Trạng thái</th><th>Thanh toán</th><th>Tổng</th><th>Ngày tạo</th><th>Thao tác</th></tr></thead>
        <tbody>{orders.map((order) => {
          const payment = order.payments?.[0];
          const orderItems = itemsByOrder.get(order.id) ?? [];
          const statusEvents = eventsByOrder.get(order.id) ?? [];
          const tableNames = order.table_session_id ? tablesBySession.get(order.table_session_id) ?? [] : [];
          return <tr key={`${order.id}:${order.id === focus ? pulse : ""}`} className={order.id === focus ? "order-row-highlight" : undefined}>
            <td>
              <b>#{order.order_number}</b><small>{order.channel.toUpperCase()}</small>
              <details><summary>{orderItems.length} dòng món</summary>
                {orderItems.map((item, index) => {
                  const snapshot = item.item_snapshot as { product_name?: string; variant_name?: string; preparation_label?: string; item_note?: string | null; combo_components?: { variant_name?: string; quantity?: number }[] };
                  const options = Array.isArray(item.selected_options) ? item.selected_options as { name?: string; price_delta_vnd?: number }[] : [];
                  return <div key={`${order.id}-item-${index}`} className="order-item-detail">
                    <b>{snapshot.product_name ?? "Món trong đơn"}</b>{snapshot.variant_name ? ` · ${snapshot.variant_name}` : ""}
                    <small>{item.quantity} × {formatVnd(item.unit_price_vnd)} = {formatVnd(Number(item.unit_price_vnd) * item.quantity)}</small>
                    {options.length ? <small>Tùy chọn: {options.map((option) => `${option.name ?? "Lựa chọn"}${option.price_delta_vnd ? ` (+${formatVnd(option.price_delta_vnd)})` : ""}`).join(", ")}</small> : null}
                    {snapshot.combo_components?.length ? <small>Thành phần: {snapshot.combo_components.map((part) => `${part.variant_name ?? "Món"} × ${part.quantity ?? 1}`).join(", ")}</small> : null}
                    <small>{snapshot.preparation_label ?? "Mặc định"}</small>
                    {snapshot.item_note ? <small>Ghi chú món: {snapshot.item_note}</small> : null}
                  </div>;
                })}
                {order.note ? <p>Ghi chú khách: {order.note}</p> : null}
                {statusEvents.length ? <details><summary>Lịch sử trạng thái</summary><ul>{statusEvents.map((event, index) => <li key={`${order.id}-event-${index}`}>
                  {dateTime(event.created_at)} · {event.from_status ? `${statusLabel(event.from_status)} → ` : ""}{statusLabel(event.to_status)}{event.note ? ` · ${event.note}` : ""}
                </li>)}</ul></details> : null}
              </details>
            </td>
            <td>{order.guest_name ?? "Khách không cung cấp tên"}<small>{order.guest_phone ?? "Không cung cấp số điện thoại"}</small>{order.guest_email&&<small>{order.guest_email}</small>}</td>
            <td>{order.fulfillment === "dine_in" ? <><b>Dùng tại quán</b><small>{tableNames.length ? tableNames.join(", ") : "Chưa gắn bàn"}</small></> : <b>Mang đi</b>}</td>
            <td><span className="status-pill" data-status={order.status}>{statusLabel(order.status)}</span></td>
            <td>{payment ? <><PaymentCollectionControl key={`${payment.id}:${payment.status}`} paymentId={payment.id} paymentMethod={payment.method} initialStatus={payment.status}/><small>{payment.method === "bank_transfer" ? "Chuyển khoản" : "Tiền mặt"} · {formatVnd(payment.amount_vnd)}</small>{payment.method === "bank_transfer" && payment.bank_transfer_snapshot ? <small>Người nhận lúc đặt: {payment.bank_transfer_snapshot.bank_name} · {payment.bank_transfer_snapshot.account_number} · {payment.bank_transfer_snapshot.account_holder} · <a href={db.storage.from("payment-qr").getPublicUrl(payment.bank_transfer_snapshot.qr_path).data.publicUrl} target="_blank" rel="noreferrer">QR đã lưu</a></small> : null}{payment.method === "bank_transfer" && !payment.bank_transfer_snapshot ? <small>Đơn cũ chưa có snapshot người nhận.</small> : null}</> : "—"}</td>
            <td className="order-total">{formatVnd(order.total_vnd)}</td>
            <td>{dateTime(order.created_at)}</td>
            <td><OrderStatusControl key={`${order.id}:${order.status}`} orderId={order.id} initialOrderStatus={order.status} /></td>
          </tr>;
        })}</tbody>
      </table></div>}
      {selectedRows.length > pageSize ? <div className="inline-form"><a className="button secondary tiny" aria-disabled={page===0} href={ordersHref({ view, status, period, from: rawFrom, to: rawTo, place, payment, page: Math.max(0,page-1) })}>Trang mới hơn</a><span>Trang {page+1} · {orders.length}/{selectedRows.length} đơn</span><a className="button secondary tiny" aria-disabled={(page+1)*pageSize>=selectedRows.length} href={ordersHref({ view, status, period, from: rawFrom, to: rawTo, place, payment, page: page+1 })}>Trang cũ hơn</a></div> : null}
    </Panel>
  </>;
}

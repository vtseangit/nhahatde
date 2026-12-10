import { getStoreOwnerClient } from "@nha-hat-de/shared/supabase/auth";
import { mergeTableSessions, moveTableSession, openTableSession, splitTableSession, transitionSession } from "../actions";
import { EmptyState, ErrorNotice, PageHeading, Panel, dateTime, statusLabel } from "../components";

export default async function TablesPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const db = await getStoreOwnerClient();
  const [{ data: tables, error: tableError }, { data: sessions, error: sessionError }] = await Promise.all([
    db.from("dining_tables").select("id,name,capacity,is_active").order("name"),
    db.from("table_sessions").select("id,status,opened_at,table_session_tables(table_id,unlinked_at,dining_tables(name))").in("status", ["open", "closing"]).order("opened_at"),
  ]);
  const activeSessions = sessions ?? [];
  const activeTableIds = new Set(activeSessions.flatMap((session) => session.table_session_tables.filter((link) => !link.unlinked_at).map((link) => link.table_id)));
  const availableTables = (tables ?? []).filter((table) => table.is_active && !activeTableIds.has(table.id));
  const openSessions = activeSessions.filter((session) => session.status === "open");
  const tableLabel = (session: typeof activeSessions[number]) => session.table_session_tables.filter((link) => !link.unlinked_at).map((link) => link.dining_tables?.[0]?.name ?? "Bàn").join(", ") || "Bàn chưa liên kết";

  return <>
    <PageHeading eyebrow="PHỤC VỤ TẠI QUÁN" title="Quản lý bàn" description="Các thay đổi phiên và liên kết bàn được xử lý bằng RPC Owner-only." />
    <ErrorNotice message={error} />
    <div className="split-grid">
      <Panel title="Danh sách bàn" detail="Mỗi bàn chỉ có thể thuộc một phiên đang hoạt động">
        {tableError ? <p className="notice error">Không đọc được danh sách bàn.</p> : !tables?.length ? <EmptyState title="Chưa có bàn" detail="Thêm bàn qua dữ liệu được Owner xác nhận." /> : <div className="table-cards">{tables.map((table) => <div className="table-card" key={table.id}><span>♧</span><b>{table.name}</b><small>{table.capacity ? `${table.capacity} chỗ` : "Sức chứa chưa khai báo"}</small><em>{!table.is_active ? "Đã ẩn" : activeTableIds.has(table.id) ? "Đang có khách" : "Sẵn sàng"}</em></div>)}</div>}
      </Panel>
      <Panel title="Mở phiên bàn" detail="Có thể gộp tối đa 8 bàn vào một phiên">
        {!availableTables.length ? <p className="muted">Không có bàn hoạt động nào đang trống.</p> : <form action={openTableSession} className="stack-form"><label>Chọn bàn<select name="table_ids" multiple size={Math.min(availableTables.length, 6)} required>{availableTables.map((table) => <option key={table.id} value={table.id}>{table.name}</option>)}</select></label><label>Ghi chú<input name="note" maxLength={500}/></label><button className="button primary">Mở phiên</button></form>}
      </Panel>
    </div>
    <Panel title="Gộp hai phiên" detail="Chỉ gộp phiên đang mở và không còn đơn đang xử lý">
      {openSessions.length < 2 ? <p className="muted">Cần ít nhất hai phiên đang mở.</p> : <form action={mergeTableSessions} className="form-row"><label>Phiên nhận bàn<select name="target_session_id" required>{openSessions.map((session) => <option key={session.id} value={session.id}>{tableLabel(session)}</option>)}</select></label><label>Phiên cần gộp<select name="source_session_id" required>{openSessions.map((session) => <option key={session.id} value={session.id}>{tableLabel(session)}</option>)}</select></label><button className="button secondary">Gộp phiên</button></form>}
    </Panel>
    <Panel title="Phiên đang hoạt động" detail="Tách, chuyển bàn hoặc đóng phiên; RPC sẽ chặn nếu còn đơn chưa hoàn tất">
      {sessionError ? <p className="notice error">Không đọc được phiên bàn.</p> : !activeSessions.length ? <EmptyState title="Không có phiên mở" detail="Mở bàn mới ở khung phía trên." /> : <div className="simple-list">{activeSessions.map((session) => {
        const links = session.table_session_tables.filter((link) => !link.unlinked_at);
        const canMutate = session.status === "open";
        const targets = openSessions.filter((target) => target.id !== session.id);
        return <article className="session-card" key={session.id}><div><b>{tableLabel(session)}</b><span>{statusLabel(session.status)} · {dateTime(session.opened_at)}</span></div>
          {canMutate && links.length > 1 && <div className="session-actions"><form action={splitTableSession} className="inline-form"><input type="hidden" name="session_id" value={session.id}/><select name="table_id" aria-label="Bàn cần tách">{links.map((link) => <option key={link.table_id} value={link.table_id}>{link.dining_tables?.[0]?.name ?? "Bàn"}</option>)}</select><button className="button tiny">Tách bàn</button></form>{targets.length > 0 && <form action={moveTableSession} className="inline-form"><input type="hidden" name="from_session_id" value={session.id}/><select name="table_id" aria-label="Bàn cần chuyển">{links.map((link) => <option key={link.table_id} value={link.table_id}>{link.dining_tables?.[0]?.name ?? "Bàn"}</option>)}</select><select name="to_session_id" aria-label="Phiên nhận bàn">{targets.map((target) => <option key={target.id} value={target.id}>{tableLabel(target)}</option>)}</select><button className="button tiny">Chuyển bàn</button></form>}</div>}
          <form action={transitionSession} className="inline-form"><input type="hidden" name="id" value={session.id}/><select name="status" aria-label="Trạng thái phiên">{(session.status === "open" ? ["closing", "cancelled"] : ["closed"]).map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}</select><button className="button tiny">Chuyển trạng thái</button></form>
        </article>;
      })}</div>}
    </Panel>
  </>;
}

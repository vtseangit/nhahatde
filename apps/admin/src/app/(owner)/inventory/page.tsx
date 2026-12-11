import { getStoreOwnerClient } from "@nha-hat-de/shared/supabase/auth";
import { postInventoryMovement,createIngredient } from "../actions";
import { EmptyState,ErrorNotice,PageHeading,Panel,formatVnd,dateTime,movementLabel } from "../components";

export default async function InventoryPage({searchParams}:{searchParams:Promise<{error?:string}>}) {
  const {error}=await searchParams;
  const db=await getStoreOwnerClient();
  const [{data:ings,error:ie},{data:rows,error:le}]=await Promise.all([
    db.from("ingredients").select("id,name,base_unit,is_active").order("name"),
    db.from("inventory_ledger").select("id,ingredient_id,movement_type,quantity,unit,unit_cost_vnd,occurred_at,source_type,ingredients(name)").order("occurred_at",{ascending:false}).limit(100),
  ]);

  // Supabase caps each response; page through the full immutable ledger for balances.
  const balances=new Map<string,number>();
  let balanceError: string | null=null;
  const pageSize=1000;
  for(let from=0;;from+=pageSize) {
    const {data,error}=await db.from("inventory_ledger").select("ingredient_id,quantity_base").order("id").range(from,from+pageSize-1);
    if(error) { balanceError="Không tính được tồn kho từ toàn bộ sổ giao dịch."; break; }
    for(const row of data??[]) balances.set(row.ingredient_id,(balances.get(row.ingredient_id)??0)+Number(row.quantity_base??0));
    if(!data||data.length<pageSize) break;
  }

  return <>
    <PageHeading eyebrow="SỔ KHO BẤT BIẾN" title="Kho nguyên liệu" description="Tồn khả dụng = tổng ledger; không ghi đè số lượng."/>
    <ErrorNotice message={error}/>
    <div className="split-grid">
      <Panel title="Thêm nguyên liệu" detail="Tên và đơn vị do Owner nhập">
        <form action={createIngredient} className="form-row"><label>Tên<input name="name" required/></label><label>Đơn vị cơ sở<input name="unit" required/></label><button className="button primary">Thêm</button></form>
      </Panel>
      <Panel title="Ghi giao dịch kho" detail="RPC idempotent post_inventory_movement">
        <form action={postInventoryMovement} className="stack-form">
          <label>Nguyên liệu<select name="ingredient" required>{ings?.map(i=><option key={i.id} value={i.id}>{i.name} ({i.base_unit})</option>)}</select></label>
          <div className="form-row"><label>Loại<select name="type">{["receipt","adjustment","waste","return"].map(t=><option key={t} value={t}>{movementLabel(t)}</option>)}</select></label><label>Số lượng có dấu<input name="quantity" type="number" step="0.000001" required/></label></div>
          <div className="form-row"><label>Đơn vị<input name="unit" required/></label><label>Đơn giá vốn VND<input name="cost" type="number" min="0" step="1" required/></label></div>
          <label>Ghi chú<input name="note"/></label><button className="button primary" disabled={!ings?.length}>Ghi vào sổ kho</button>
        </form>
        {!ings?.length&&<p className="fine-print">Chưa có nguyên liệu; module chưa tạo nguyên liệu.</p>}
      </Panel>
      <Panel title="Tồn hiện tại" detail="Số dư tổng hợp từ toàn bộ giao dịch kho">
        {balanceError?<p className="notice error">{balanceError}</p>:ie?<p className="notice error">Không đọc được nguyên liệu.</p>:!ings?.length?<EmptyState title="Chưa có nguyên liệu" detail="Schema chưa có ngưỡng cảnh báo tồn."/>:<div className="simple-list">{ings.map(i=><div key={i.id}><b>{i.name}</b><span>{(balances.get(i.id)??0).toLocaleString("vi-VN")} {i.base_unit}</span></div>)}</div>}
      </Panel>
    </div>
    <Panel title="Giao dịch kho gần đây" detail="100 giao dịch mới nhất">
      {le?<p className="notice error">Không đọc được ledger.</p>:!rows?.length?<EmptyState title="Chưa có giao dịch" detail="Sẽ hiển thị khi RPC ghi thành công."/>:<div className="table-scroll"><table><thead><tr><th>Thời gian</th><th>Nguyên liệu</th><th>Loại</th><th>Số lượng</th><th>Đơn giá vốn</th><th>Nguồn</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{dateTime(r.occurred_at)}</td><td>{r.ingredients?.[0]?.name??"—"}</td><td>{movementLabel(r.movement_type)}</td><td>{Number(r.quantity).toLocaleString("vi-VN")} {r.unit}</td><td>{r.unit_cost_vnd==null?"Chưa ghi":formatVnd(r.unit_cost_vnd)}</td><td>{r.source_type}</td></tr>)}</tbody></table></div>}
    </Panel>
  </>;
}

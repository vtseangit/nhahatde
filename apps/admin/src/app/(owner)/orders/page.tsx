import { getStoreOwnerClient } from "@nha-hat-de/shared/supabase/auth";
import { confirmBankTransfer,transitionOrder } from "../actions";
import { ErrorNotice,EmptyState,PageHeading,Panel,formatVnd,dateTime,statusLabel } from "../components";

const next:Record<string,string[]>={placed:["accepted","cancelled"],accepted:["preparing","cancelled"],preparing:["ready","cancelled"],ready:["completed"]};

export default async function OrdersPage({searchParams}:{searchParams:Promise<{error?:string}>}) {
  const {error}=await searchParams;
  const db=await getStoreOwnerClient();
  const {data,error:dbError}=await db.from("orders").select("id,order_number,channel,fulfillment,status,total_vnd,created_at,guest_name,guest_phone,note,payments(id,method,status,amount_vnd,bank_transfer_snapshot)").order("created_at",{ascending:false}).limit(100);

  return <>
    <PageHeading eyebrow="VẬN HÀNH" title="Đơn hàng" description="Cập nhật trạng thái đơn qua state machine; Owner tự đối soát chuyển khoản."/>
    <ErrorNotice message={error}/>
    <Panel title="Đơn hàng gần nhất" detail="Tối đa 100 · chuyển khoản chỉ được ghi nhận sau khi Owner đối soát">
      {dbError?<p className="notice error">Không tải được đơn. Kiểm tra migration và quyền Owner.</p>:!data?.length?<EmptyState title="Chưa có đơn hàng" detail="Các đơn thật sẽ xuất hiện khi được backend tạo."/>:<div className="table-scroll"><table><thead><tr><th>Đơn</th><th>Khách</th><th>Loại</th><th>Trạng thái</th><th>Thanh toán</th><th>Ngày tạo</th><th>Tổng</th><th>Thao tác</th></tr></thead><tbody>{data.map(o=>{
        const payment=o.payments?.[0];
        return <tr key={o.id}>
          <td><b>#{o.order_number}</b><small>{o.channel.toUpperCase()} · {o.fulfillment}</small></td>
          <td>{o.guest_name??"Khách tại quầy"}<small>{o.guest_phone??"—"}</small></td>
          <td>{o.channel==="pos"?"Tại quán":"Online"}</td>
          <td><span className="status-pill">{statusLabel(o.status)}</span></td>
          <td>{payment?<><span className="status-pill">{statusLabel(payment.status)}</span><small>{payment.method==="bank_transfer"?"Chuyển khoản":"Tiền mặt"} · {formatVnd(payment.amount_vnd)}</small>{payment.method==="bank_transfer"&&(payment.bank_transfer_snapshot?<small>Người nhận lúc đặt: {payment.bank_transfer_snapshot.bank_name} · {payment.bank_transfer_snapshot.account_number} · {payment.bank_transfer_snapshot.account_holder} · <a href={db.storage.from("payment-qr").getPublicUrl(payment.bank_transfer_snapshot.qr_path).data.publicUrl} target="_blank" rel="noreferrer">QR đã lưu</a></small>:<small>Đơn cũ chưa có snapshot người nhận trong hệ thống.</small>)}</>:"—"}</td>
          <td>{dateTime(o.created_at)}</td>
          <td>{formatVnd(o.total_vnd)}</td>
          <td><div className="stack-form">
            {payment?.method==="bank_transfer"&&payment.status==="pending"?<form action={confirmBankTransfer}><input type="hidden" name="payment_id" value={payment.id}/><button className="button tiny">Xác nhận đã nhận tiền</button></form>:null}
            {next[o.status]?.length?<form action={transitionOrder} className="inline-form"><input type="hidden" name="id" value={o.id}/><select name="status" aria-label="Trạng thái mới">{next[o.status].map(s=><option key={s} value={s}>{statusLabel(s)}</option>)}</select><button className="button tiny">Cập nhật đơn</button></form>:!payment||payment.status!=="pending"?<span className="muted">Kết thúc</span>:null}
          </div></td>
        </tr>;
      })}</tbody></table></div>}
    </Panel>
  </>;
}

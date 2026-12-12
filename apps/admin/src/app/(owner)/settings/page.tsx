import Image from "next/image";
import { getStoreOwnerClient } from "@nha-hat-de/shared/supabase/auth";
import { saveBankTransferSettings,saveSettings,setBankTransferEnabled } from "../actions";
import { ErrorNotice,PageHeading,Panel } from "../components";
import QrSubmitButton from "./qr-submit-button";

export default async function SettingsPage({searchParams}:{searchParams:Promise<{error?:string;saved?:string}>}){
  const {error,saved}=await searchParams;
  const db=await getStoreOwnerClient();
  const {data,error:dbError}=await db.from("store_settings").select("store_name,timezone,currency,phone,address,business_hours_start,business_hours_end,is_accepting_orders").eq("id",1).maybeSingle();
  const {data:bank}=await db.from("bank_transfer_settings").select("bank_name,bank_bin,account_number,account_holder,qr_path,is_enabled").eq("id",1).maybeSingle();
  const qrUrl=bank?.qr_path?db.storage.from("payment-qr").getPublicUrl(bank.qr_path).data.publicUrl:null;
  const start=data?.business_hours_start?.slice(0,5)??"10:00";
  const end=data?.business_hours_end?.slice(0,5)??"23:00";
  return <>
    <PageHeading eyebrow="THÔNG TIN CỬA HÀNG" title="Cài đặt" description="Thông tin cửa hàng, giờ nhận đơn và tài khoản thanh toán."/>
    <ErrorNotice message={error}/>
    {saved==="1"&&<p className="notice success" role="status">Đã lưu và xác minh QR chuyển khoản. Bạn có thể bật nhận chuyển khoản.</p>}
    <div className="settings-grid">
      <Panel title="Cấu hình cửa hàng" detail="Số điện thoại và giờ hoạt động theo thông tin đã cung cấp">
        <ErrorNotice message={dbError?"Không tải được cài đặt từ Supabase.":undefined}/>
        <form action={saveSettings} className="stack-form">
          <label>Tên cửa hàng<input name="store_name" defaultValue={data?.store_name??"NHÀ HẠT DẺ"} required/></label>
          <label>Múi giờ<input name="timezone" defaultValue={data?.timezone??"Asia/Ho_Chi_Minh"} required/></label>
          <label>Số điện thoại<input name="phone" type="tel" defaultValue={data?.phone??"0373000300"} required/></label>
          <label>Địa chỉ (tùy chọn)<input name="address" defaultValue={data?.address??""}/></label>
          <div className="form-row"><label>Mở cửa<input name="business_hours_start" type="time" defaultValue={start} required/></label><label>Đóng cửa<input name="business_hours_end" type="time" defaultValue={end} required/></label></div>
          <label>Tiền tệ<input value="VND" disabled readOnly/></label>
          <label className="toggle-row"><input name="is_accepting_orders" type="checkbox" defaultChecked={data?.is_accepting_orders??false}/><span>Cho phép khách gửi đơn online trong giờ hoạt động</span></label>
          <button className="button primary">Lưu cài đặt</button>
        </form>
      </Panel>
      <Panel title="Tài khoản nhận chuyển khoản" detail="Nhập thông tin tài khoản và tải ảnh VietQR tĩnh đúng số tài khoản.">
        <form action={saveBankTransferSettings} className="stack-form" encType="multipart/form-data">
          <label>Tên ngân hàng<input name="bank_name" defaultValue={bank?.bank_name??""} required maxLength={100} placeholder="Ví dụ: Vietcombank"/></label>
          <label>Mã BIN ngân hàng (6 số)<input name="bank_bin" defaultValue={bank?.bank_bin??""} inputMode="numeric" pattern="[0-9]{6}" required/></label>
          <label>Số tài khoản<input name="account_number" defaultValue={bank?.account_number??""} inputMode="numeric" required maxLength={32}/></label>
          <label>Tên chủ tài khoản<input name="account_holder" defaultValue={bank?.account_holder??""} required maxLength={100}/></label>
          <label>Ảnh QR chuyển khoản (PNG/JPEG/WebP, tối đa 2 MB)<input name="qr_image" type="file" accept="image/png,image/jpeg,image/webp" required/></label>
          {qrUrl&&<div><Image src={qrUrl} alt="QR nhận chuyển khoản đã xác minh" width={180} height={180} unoptimized/><p className="muted">Đã cấu hình: {bank?.bank_name} · {bank?.account_number}</p></div>}
          <QrSubmitButton/>
        </form>
        {bank&&<><p className="notice warning">Chuyển khoản đang {bank.is_enabled?"bật":"tắt"}.</p><form action={setBankTransferEnabled}><input type="hidden" name="enabled" value={String(!bank.is_enabled)}/><button className="button secondary">{bank.is_enabled?"Tắt nhận chuyển khoản":"Bật nhận chuyển khoản"}</button></form></>}
        <div className="notice warning">QR được đọc và xác minh trên máy chủ. Chỉ nhận VietQR tĩnh VND, BIN và số tài khoản phải khớp; QR có số tiền cố định không dùng được.</div>
        <div className="notice warning">Lưu hoặc thay QR sẽ tắt chuyển khoản để tránh nhận nhầm. Sau khi xác minh, hãy bật lại. Đơn cũ giữ nguyên thông tin nhận tiền.</div>
      </Panel>
      <div className="notice warning">Đơn online chỉ nhận khi bật công tắc. Món hết hàng tự mở bán lại vào ngày hôm sau.</div>
    </div>
  </>;
}

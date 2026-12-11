"use client";

import Image from "next/image";
import { useRef, useState, type FormEvent } from "react";
import { createSupabaseBrowserClient } from "@nha-hat-de/shared/supabase/client";
import type { CartLine } from "@/lib/cart";
import type { PublicCatalog } from "@/lib/catalog";
import type { BankTransferDetails } from "@/components/storefront";

export type OnlineOrderReceipt = { order_number: number | string; total_vnd: number | string; tracking_token: string; payment_method?:string };
type TrackResult = { status?: string; total_vnd?: number | string; error_code?: string };
const makeToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
const money = (value: number) => `${new Intl.NumberFormat("vi-VN").format(value)} ₫`;

export default function OnlineCheckout({ lines, catalog, unavailable, receipt, onOrderCreated,bankTransfer }: { lines: CartLine[]; catalog: PublicCatalog | null; unavailable: boolean; receipt: OnlineOrderReceipt | null; onOrderCreated: (receipt: OnlineOrderReceipt) => void;bankTransfer:BankTransferDetails|null }) {
  const idempotency = useRef<{ signature: string; key: string } | null>(null);
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [trackingToken, setTrackingToken] = useState("");
  const [tracking, setTracking] = useState<TrackResult | null>(null);
  const [trackingError, setTrackingError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!catalog || unavailable) return;
    const data = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try {
      const items = lines.map((line) => {
        const product = catalog.products.find((item) => item.id === line.productId);
        if (!product) throw new Error("Một món không còn trong menu hiện tại.");
        return product.isCombo
          ? { combo_product_id: product.id, quantity: line.quantity, option_ids: [] }
          : { variant_id: line.variantId, quantity: line.quantity, option_ids: line.options.map((option) => option.id) };
      });
      const requestSignature = JSON.stringify([items, data.get("guest_name"), data.get("guest_phone"), data.get("note"), paymentMethod]);
      if (idempotency.current?.signature !== requestSignature) idempotency.current = { signature: requestSignature, key: makeToken() };
      const supabase = createSupabaseBrowserClient();
      const { data: result, error: rpcError } = await supabase.rpc("place_online_order", {
        p_items: items,
        p_guest_name: String(data.get("guest_name") ?? ""),
        p_guest_phone: String(data.get("guest_phone") ?? ""),
        p_guest_email: null,
        p_payment_method: paymentMethod,
        p_idempotency_key: idempotency.current.key,
        p_note: String(data.get("note") ?? "") || null,
        p_bank_settings_version: paymentMethod==="bank_transfer"?bankTransfer?.configVersion:null,
      });
      if (rpcError) throw new Error("Backend chưa nhận được đơn. Kiểm tra giờ nhận đơn, giá, lựa chọn và tồn kho rồi thử lại.");
      const response = result as OnlineOrderReceipt & { error_code?: string; message?: string };
      if (response.error_code) throw new Error(response.message ?? "Đơn chưa được tiếp nhận.");
      if (!response.order_number || !response.tracking_token) throw new Error("Backend trả kết quả không đầy đủ; hãy thử lại cùng giỏ hàng.");
      setTrackingNumber(String(response.order_number)); setTrackingToken(response.tracking_token); onOrderCreated({...response,payment_method:paymentMethod});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể gửi đơn lúc này.");
    } finally { setBusy(false); }
  }

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setTracking(null); setTrackingError("");
    try {
      const { data, error: rpcError } = await createSupabaseBrowserClient().rpc("get_public_order_status", { p_order_number: trackingNumber, p_tracking_token: trackingToken });
      if (rpcError) throw new Error("Không thể tra cứu đơn. Kiểm tra mã đơn và token.");
      const result = data as TrackResult;
      if (result.error_code) throw new Error("Không tìm thấy đơn với thông tin tra cứu này.");
      setTracking(result);
    } catch (cause) { setTrackingError(cause instanceof Error ? cause.message : "Không thể tra cứu đơn."); }
  }

  if (!lines.length && !receipt) return null;
  return <>
    {receipt ? <section className="checkout-form"><strong>Đơn #{receipt.order_number} đã được tiếp nhận</strong><p>Tổng backend xác nhận: {money(Number(receipt.total_vnd))}. Mã tra cứu bí mật chỉ hiển thị cho bạn:</p><code className="tracking-token">{receipt.tracking_token}</code>{receipt.payment_method==="bank_transfer"&&bankTransfer?<div className="transfer-payment"><h3>Chuyển khoản ngân hàng · Chờ quán xác nhận</h3><Image src={bankTransfer.qrUrl} alt="Mã QR chuyển khoản của NHÀ HẠT DẺ" width={220} height={220} unoptimized/><p>Ngân hàng: <b>{bankTransfer.bankName}</b></p><p>Số tài khoản: <b>{bankTransfer.accountNumber}</b></p><p>Chủ tài khoản: <b>{bankTransfer.accountHolder}</b></p><p>Số tiền: <b>{money(Number(receipt.total_vnd))}</b></p><p>Nội dung: <b>Đơn {receipt.order_number}</b></p><p className="muted">Đơn chỉ được đánh dấu đã thanh toán sau khi quán kiểm tra tiền vào tài khoản.</p></div>:<p className="muted">Hãy lưu token tra cứu. Tiền mặt thanh toán khi nhận món.</p>}</section> : <form className="checkout-form" onSubmit={submit}>
      <strong>Thông tin nhận món</strong>
      <label>Họ tên<input name="guest_name" maxLength={120} required autoComplete="name"/></label>
      <label>Số điện thoại<input name="guest_phone" type="tel" maxLength={32} required autoComplete="tel"/></label>
      <label>Thanh toán<select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}><option value="cash">Tiền mặt khi nhận món</option>{bankTransfer&&<option value="bank_transfer">Chuyển khoản ngân hàng · chờ quán xác nhận</option>}</select></label>
      {paymentMethod==="bank_transfer"&&bankTransfer&&<div className="transfer-payment"><Image src={bankTransfer.qrUrl} alt="Mã QR chuyển khoản của NHÀ HẠT DẺ" width={180} height={180} unoptimized/><p>{bankTransfer.bankName} · {bankTransfer.accountNumber}</p><p>Chủ tài khoản: <b>{bankTransfer.accountHolder}</b></p><small>QR đã được cửa hàng xác minh. Đơn hàng vẫn chờ đối soát sau khi đặt.</small></div>}
      <label>Ghi chú<input name="note" maxLength={500}/></label>
      {error && <p className="inline-warning" role="alert">{error}</p>}
      <button className="button button--primary button--full" type="submit" disabled={busy || unavailable || !lines.length}>{busy ? "Đang gửi…" : "Gửi đơn đến quán"}</button>
      <small>Backend kiểm tra lại giá, lựa chọn và tồn kho. Chuyển khoản chỉ được xác nhận sau khi quán đối soát tiền vào.</small>
    </form>}
    <form className="tracking-form" onSubmit={lookup}>
      <strong>Tra cứu đơn</strong>
      <label>Mã đơn<input inputMode="numeric" value={trackingNumber} onChange={(event) => setTrackingNumber(event.target.value)} required/></label>
      <label>Token tra cứu<input value={trackingToken} onChange={(event) => setTrackingToken(event.target.value)} minLength={64} maxLength={64} required/></label>
      <button className="button button--outline button--full" type="submit">Tra cứu trạng thái</button>
      {trackingError && <p className="inline-warning" role="alert">{trackingError}</p>}
      {tracking && <p className="tracking-result" role="status">Đơn #{trackingNumber} · {tracking.status} · {money(Number(tracking.total_vnd ?? 0))}</p>}
    </form>
  </>;
}

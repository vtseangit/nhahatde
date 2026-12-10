"use client";

import { useState } from "react";
import { createPosOrder } from "../actions";

type CatalogVariant = { id: string; name: string; price_vnd: number; products: { name: string } | { name: string }[] };
type OpenSession = { id: string; label: string };
type Line = { variant_id: string; quantity: number };

const money = (value: number) => `${new Intl.NumberFormat("vi-VN").format(value)} ₫`;
const newKey = () => crypto.randomUUID().replaceAll("-", "");

export default function PosForm({ variants, sessions }: { variants: CatalogVariant[]; sessions: OpenSession[] }) {
  const [key, setKey] = useState("");
  const [variantId, setVariantId] = useState(variants[0]?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [lines, setLines] = useState<Line[]>([]);
  const [fulfillment, setFulfillment] = useState("pickup");
  const add = () => {
    if (!variantId) return;
    setLines((current) => {
      const existing = current.find((line) => line.variant_id === variantId);
      return existing
        ? current.map((line) => line.variant_id === variantId ? { ...line, quantity: Math.min(20, line.quantity + quantity) } : line)
        : [...current, { variant_id: variantId, quantity }];
    });
    setKey(newKey());
  };
  const total = lines.reduce((sum, line) => sum + Number(variants.find((item) => item.id === line.variant_id)?.price_vnd ?? 0) * line.quantity, 0);

  if (!variants.length) return <div className="notice warning">Chưa có phiên bản giá đang bán. Kiểm tra catalog Supabase.</div>;

  return <form action={createPosOrder} className="stack-form">
    <label>Món<select value={variantId} onChange={(event) => setVariantId(event.target.value)}>{variants.map((item) => { const product = Array.isArray(item.products) ? item.products[0] : item.products; return <option key={item.id} value={item.id}>{product?.name ?? "Món"} · {item.name} · {money(Number(item.price_vnd))}</option>; })}</select></label>
    <div className="form-row"><label>Số lượng<input type="number" min="1" max="20" value={quantity} onChange={(event) => setQuantity(Math.max(1, Math.min(20, Number(event.target.value) || 1)))}/></label><button className="button secondary" type="button" onClick={add}>Thêm món</button></div>
    {lines.length > 0 && <div className="simple-list">{lines.map((line) => { const item = variants.find((candidate) => candidate.id === line.variant_id)!; const product = Array.isArray(item.products) ? item.products[0] : item.products; return <div key={line.variant_id}><b>{product?.name} · {item.name} × {line.quantity}</b><span>{money(Number(item.price_vnd) * line.quantity)} <button type="button" className="text-button" onClick={() => { setLines((current) => current.filter((entry) => entry.variant_id !== line.variant_id)); setKey(newKey()); }}>Xóa</button></span></div>; })}<div><b>Tạm tính</b><span>{money(total)}</span></div></div>}
    <input type="hidden" name="items" value={JSON.stringify(lines)}/>
    <input type="hidden" name="idempotency_key" value={key}/>
    <div className="form-row"><label>Hình thức<select name="fulfillment" value={fulfillment} onChange={(event) => { setFulfillment(event.target.value); setKey(newKey()); }}><option value="pickup">Mang đi</option><option value="dine_in">Dùng tại quán</option></select></label><label>Thanh toán<select name="payment_method" onChange={() => setKey(newKey())}><option value="cash">Tiền mặt</option><option value="bank_transfer">Chuyển khoản (chờ đối soát)</option></select></label></div>
    {fulfillment === "dine_in" && <label>Phiên bàn<select name="table_session_id" required onChange={() => setKey(newKey())}><option value="">Chọn phiên đang mở</option>{sessions.map((session) => <option key={session.id} value={session.id}>{session.label}</option>)}</select></label>}
    {fulfillment !== "dine_in" && <input type="hidden" name="table_session_id" value=""/>}
    <label>Ghi chú<input name="note" maxLength={500} onChange={() => setKey(newKey())}/></label>
    <button className="button primary" disabled={!lines.length || !key}>Tạo đơn · {money(total)}</button>
    <p className="fine-print">Backend tự xác minh giá, tùy chọn, tồn kho và quyền Owner trong một giao dịch. Tiền mặt POS được ghi nhận; chuyển khoản vẫn chờ đối soát.</p>
  </form>;
}

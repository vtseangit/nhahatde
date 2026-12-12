"use client";

import { useState } from "react";
import { createPosOrder } from "../actions";
import { getPreparationConfig, type PreparationKind } from "./product-preferences";

type CatalogVariant = { id: string; name: string; price_vnd: number; products: { name: string; category_name?: string } | { name: string; category_name?: string }[] };
type OpenSession = { id: string; label: string };
type Line = { id: string; variant_id: string; quantity: number; preparation_kind: PreparationKind; preparation_label: string; item_note: string };

const money = (value: number) => `${new Intl.NumberFormat("vi-VN").format(value)} ₫`;
const newKey = () => crypto.randomUUID().replaceAll("-", "");

export default function PosForm({ variants, sessions }: { variants: CatalogVariant[]; sessions: OpenSession[] }) {
  const [key, setKey] = useState("");
  const [variantId, setVariantId] = useState(variants[0]?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [preparationChoice, setPreparationChoice] = useState("");
  const [itemNote, setItemNote] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [fulfillment, setFulfillment] = useState("pickup");
  const selectedVariant = variants.find((item) => item.id === variantId) ?? variants[0];
  const selectedProduct = selectedVariant ? (Array.isArray(selectedVariant.products) ? selectedVariant.products[0] : selectedVariant.products) : null;
  const preparation = getPreparationConfig(selectedProduct?.category_name ?? "", selectedProduct?.name ?? "");
  const selectedPreparationLabel = preparation.choices.includes(preparationChoice) ? preparationChoice : preparation.defaultChoice;
  const add = () => {
    if (!variantId) return;
    const cleanNote = itemNote.trim();
    setLines((current) => {
      const existing = current.find((line) => line.variant_id === variantId && line.preparation_kind === preparation.kind && line.preparation_label === selectedPreparationLabel && line.item_note === cleanNote);
      return existing
        ? current.map((line) => line.id === existing.id ? { ...line, quantity: Math.min(20, line.quantity + quantity) } : line)
        : [...current, { id: crypto.randomUUID(), variant_id: variantId, quantity, preparation_kind: preparation.kind, preparation_label: selectedPreparationLabel, item_note: cleanNote }];
    });
    setItemNote("");
    setKey(newKey());
  };
  const total = lines.reduce((sum, line) => sum + Number(variants.find((item) => item.id === line.variant_id)?.price_vnd ?? 0) * line.quantity, 0);

  if (!variants.length) return <div className="notice warning">Chưa có phiên bản giá đang bán. Kiểm tra danh sách món trong mục Thực đơn.</div>;

  return <form action={createPosOrder} className="stack-form">
    <label>Món<select value={variantId} onChange={(event) => { const nextId = event.target.value; setVariantId(nextId); const nextVariant = variants.find((item) => item.id === nextId); const nextProduct = nextVariant ? (Array.isArray(nextVariant.products) ? nextVariant.products[0] : nextVariant.products) : null; const nextConfig = getPreparationConfig(nextProduct?.category_name ?? "", nextProduct?.name ?? ""); setPreparationChoice(nextConfig.defaultChoice); }}>
      {variants.map((item) => { const product = Array.isArray(item.products) ? item.products[0] : item.products; return <option key={item.id} value={item.id}>{product?.name ?? "Món"} · {item.name} · {money(Number(item.price_vnd))}</option>; })}
    </select></label>
    {preparation.kind !== "default" && <fieldset className="pos-preparation-choice"><legend>{preparation.label}</legend><div>{preparation.choices.map((choice) => <label key={choice}><input type="radio" name="preparation-choice" value={choice} checked={selectedPreparationLabel === choice} onChange={() => setPreparationChoice(choice)}/>{choice}</label>)}</div></fieldset>}
    <label>Ghi chú riêng cho món<input maxLength={250} value={itemNote} onChange={(event) => setItemNote(event.target.value)} placeholder="Ví dụ: ít đá, không hành"/></label>
    <div className="form-row"><label>Số lượng<input type="number" min="1" max="20" value={quantity} onChange={(event) => setQuantity(Math.max(1, Math.min(20, Number(event.target.value) || 1)))}/></label><button className="button secondary" type="button" onClick={add}>Thêm món</button></div>
    {lines.length > 0 && <div className="simple-list">{lines.map((line) => { const item = variants.find((candidate) => candidate.id === line.variant_id)!; const product = Array.isArray(item.products) ? item.products[0] : item.products; return <div className="pos-cart-line" key={line.id}><b>{product?.name} · {item.name} · {line.preparation_label} × {line.quantity}</b><span>{money(Number(item.price_vnd) * line.quantity)} <button type="button" className="text-button" onClick={() => { setLines((current) => current.filter((entry) => entry.id !== line.id)); setKey(newKey()); }}>Xóa</button></span>{line.item_note && <small>Ghi chú món: {line.item_note}</small>}<label>Ghi chú riêng cho món<input maxLength={250} value={line.item_note} onChange={(event) => { const value = event.target.value; setLines((current) => current.map((entry) => entry.id === line.id ? { ...entry, item_note: value } : entry)); setKey(newKey()); }}/></label></div>; })}<div><b>Tạm tính</b><span>{money(total)}</span></div></div>}
    <input type="hidden" name="items" value={JSON.stringify(lines.map(({ variant_id, quantity, preparation_kind, preparation_label, item_note }) => ({ variant_id, quantity, preparation_kind, preparation_label, item_note })))}/>
    <input type="hidden" name="idempotency_key" value={key}/>
    <div className="form-row"><label>Hình thức<select name="fulfillment" value={fulfillment} onChange={(event) => { setFulfillment(event.target.value); setKey(newKey()); }}><option value="pickup">Mang đi</option><option value="dine_in">Dùng tại quán</option></select></label><label>Thanh toán<select name="payment_method" onChange={() => setKey(newKey())}><option value="cash">Tiền mặt</option><option value="bank_transfer">Chuyển khoản (chờ đối soát)</option></select></label></div>
    {fulfillment === "dine_in" && <label>Phiên bàn<select name="table_session_id" required onChange={() => setKey(newKey())}><option value="">Chọn phiên đang mở</option>{sessions.map((session) => <option key={session.id} value={session.id}>{session.label}</option>)}</select></label>}
    {fulfillment !== "dine_in" && <input type="hidden" name="table_session_id" value=""/>}
    <label>Ghi chú chung cho đơn<input name="note" maxLength={500} onChange={() => setKey(newKey())}/></label>
    <button className="button primary" disabled={!lines.length || !key}>Tạo đơn · {money(total)}</button>
    <p className="fine-print">Giá, lựa chọn và tình trạng món được kiểm tra trước khi ghi đơn. Hãy xác nhận thanh toán sau khi nhận hoặc kiểm tra giao dịch.</p>
  </form>;
}

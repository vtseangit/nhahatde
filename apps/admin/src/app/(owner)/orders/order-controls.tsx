"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@nha-hat-de/shared/supabase/client";

const labels: Record<string, string> = {
  placed: "Mới đặt", accepted: "Đã xác nhận", preparing: "Đang chuẩn bị",
  ready: "Đã làm xong", completed: "Đã mang ra cho khách", cancelled: "Đã hủy",
  pending: "Chưa thu", captured: "Đã thu tiền", authorized: "Đã xác thực",
  failed: "Thất bại", cancelled_payment: "Đã hủy thanh toán", refunded: "Đã hoàn tiền",
};
const progression: Record<string, string[]> = {
  placed: ["accepted", "preparing", "ready", "completed"],
  accepted: ["preparing", "ready", "completed"],
  preparing: ["ready", "completed"], ready: ["completed"],
};

export default function OrderStatusControl({ orderId, initialOrderStatus }: {
  orderId: string;
  initialOrderStatus: string;
}) {
  const router = useRouter();
  const [orderStatus, setOrderStatus] = useState(initialOrderStatus);
  const [target, setTarget] = useState(initialOrderStatus === "ready" ? "completed" : "ready");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const canChange = Boolean(progression[orderStatus]);
  const canCancel = ["placed", "accepted", "preparing"].includes(orderStatus);

  async function updateOrder() {
    if (target === "cancelled" && note.trim().length < 5) {
      setMessage("Nhập lý do hủy (ít nhất 5 ký tự).");
      return;
    }
    const oldStatus = orderStatus;
    const optimisticStatus = target;
    setOrderStatus(optimisticStatus);
    setMessage("");
    setBusy(true);
    try {
      const db = createSupabaseBrowserClient();
      const steps = target === "cancelled" ? ["cancelled"] : (progression[oldStatus] ?? []);
      const end = target === "completed" ? "completed" : "ready";
      const finalIndex = steps.indexOf(end);
      const selectedSteps = steps.slice(0, finalIndex + 1);
      if (!selectedSteps.length) throw new Error("Trạng thái đơn không còn thay đổi được.");
      for (const nextStatus of selectedSteps) {
        const { error } = await db.rpc("transition_order", {
          p_order_id: orderId, p_to: nextStatus, p_note: nextStatus === "cancelled" ? note.trim() : null,
        });
        if (error) throw new Error(nextStatus === "cancelled" ? "Không thể hủy đơn ở trạng thái hiện tại." : "Không cập nhật được đơn. Tải lại danh sách để kiểm tra.");
      }
      router.refresh();
    } catch (error) {
      setOrderStatus(oldStatus);
      setMessage(error instanceof Error ? error.message : "Không cập nhật được đơn.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return <div className="order-controls">
    <span className="status-pill">{labels[orderStatus] ?? orderStatus}</span>
    {canChange ? <div className="order-status-actions">
      <select aria-label="Chọn kết quả xử lý" value={target} onChange={(event) => setTarget(event.target.value)} disabled={busy}>
        <option value="cancelled" disabled={!canCancel}>Đã hủy</option>
        <option value="ready">Đã làm xong</option>
        <option value="completed">Đã mang ra cho khách</option>
      </select>
      {target === "cancelled" ? <input aria-label="Lý do hủy" placeholder="Lý do hủy (bắt buộc)" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} disabled={busy} /> : null}
      <button className="button tiny" type="button" onClick={() => void updateOrder()} disabled={busy}>{busy ? "Đang lưu…" : "Cập nhật"}</button>
    </div> : <small>{labels[orderStatus] ?? orderStatus}</small>}
    {message ? <small className="notice error order-action-message" role="alert">{message}</small> : null}
  </div>;
}

export function PaymentCollectionControl({ paymentId, paymentMethod, initialStatus }: {
  paymentId: string;
  paymentMethod: string;
  initialStatus: string;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const collected = status === "captured" || status === "authorized";
  async function markCollected(checked: boolean) {
    if (!checked || status !== "pending") return;
    setStatus("captured");
    setBusy(true);
    setMessage("");
    try {
      const { error } = await createSupabaseBrowserClient().rpc("transition_payment", {
        p_payment_id: paymentId, p_to: "captured", p_refunded_vnd: null,
        p_note: `Owner xác nhận đã thu ${paymentMethod === "bank_transfer" ? "chuyển khoản" : "tiền mặt"}`,
      });
      if (error) throw new Error("Chưa xác nhận được khoản thu. Vui lòng thử lại.");
      router.refresh();
    } catch (error) {
      setStatus(initialStatus);
      setMessage(error instanceof Error ? error.message : "Chưa xác nhận được khoản thu.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return <div className="payment-collection">
    <span className="status-pill">{labels[status] ?? status}</span>
    <label className="collect-checkbox"><input type="checkbox" checked={collected} disabled={status !== "pending" || busy} onChange={(event) => void markCollected(event.target.checked)} /><span>{collected ? "Đã thu" : "Tích để xác nhận đã thu"}</span></label>
    {message ? <small className="notice error order-action-message" role="alert">{message}</small> : null}
  </div>;
}

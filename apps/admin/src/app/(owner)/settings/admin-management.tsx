"use client";

import { useState } from "react";

export default function AdminManagement({ configured }: { configured: boolean }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [hasPin, setHasPin] = useState(configured);

  async function submit(formData: FormData, action: "set-pin" | "invite") {
    setBusy(true); setNotice(""); setError("");
    try {
      const payload = action === "set-pin"
        ? { action, currentPin: String(formData.get("current_pin") ?? ""), newPin: String(formData.get("new_pin") ?? "") }
        : { action, email: String(formData.get("email") ?? ""), pin: String(formData.get("pin") ?? "") };
      const response = await fetch("/api/admin-management", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const result = await response.json() as { message?: string };
      if (!response.ok) { setError(result.message ?? "Không hoàn tất được yêu cầu."); return; }
      setNotice(result.message ?? "Đã lưu.");
      if (action === "set-pin") setHasPin(true);
      (document.activeElement as HTMLElement | null)?.blur();
    } catch { setError("Không kết nối được máy chủ. Vui lòng thử lại."); }
    finally { setBusy(false); }
  }

  return <div className="stack-form">
    {!configured && <p className="notice warning">{hasPin ? "PIN đã được tạo." : "Tạo PIN xác nhận 8 chữ số trước khi mời Admin mới. Chỉ Owner đã đăng nhập mới được vào phần này."}</p>}
    {configured && <p className="notice warning">PIN quản lý Admin đã được thiết lập. Nhập PIN hiện tại để đổi PIN.</p>}
    <form action={(data) => submit(data, "set-pin")} className="stack-form">
      {hasPin && <label>PIN hiện tại<input name="current_pin" type="password" inputMode="numeric" pattern="[0-9]{8}" minLength={8} maxLength={8} autoComplete="off" required/></label>}
      <label>{hasPin ? "PIN mới (8 chữ số)" : "Tạo PIN (8 chữ số)"}<input name="new_pin" type="password" inputMode="numeric" pattern="[0-9]{8}" minLength={8} maxLength={8} autoComplete="new-password" required/></label>
      <button className="button secondary" disabled={busy}>{busy ? "Đang lưu…" : hasPin ? "Đổi PIN" : "Tạo PIN"}</button>
    </form>
    <form action={(data) => submit(data, "invite")} className="stack-form">
      <label>Email Admin mới<input name="email" type="email" autoComplete="off" required maxLength={254}/></label>
      <label>PIN xác nhận<input name="pin" type="password" inputMode="numeric" pattern="[0-9]{8}" minLength={8} maxLength={8} autoComplete="off" required disabled={!hasPin}/></label>
      <button className="button primary" disabled={busy || !hasPin}>{busy ? "Đang gửi thư mời…" : "Gửi thư mời Admin"}</button>
    </form>
    {error && <p className="notice error" role="alert">{error}</p>}
    {notice && <p className="notice warning" role="status">{notice}</p>}
    <p className="muted">Tài khoản được mời nhận email riêng để xác nhận và tự đặt mật khẩu. Không dùng lại email Owner hiện tại.</p>
  </div>;
}

"use client";

import { useState } from "react";
import { createSupabaseBrowserClient } from "@nha-hat-de/shared/supabase/client";

const APPROVER_EMAIL = "trfvws@gmail.com";
const PRODUCTION_ADMIN_URL = "https://nhahatde-v1vu.vercel.app";

export default function RegisterPage() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function requestApproval(formData: FormData) {
    const candidateEmail = String(formData.get("email") ?? "").trim().toLowerCase();
    if (!candidateEmail || candidateEmail === APPROVER_EMAIL) {
      setError("Nhập email muốn đăng ký Admin. Email gốc nhận xác nhận không dùng để đăng ký.");
      return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      // Vercel preview URLs are not in Supabase's production redirect allowlist.
      // Always return email approvals to the canonical Production domain.
      const appOrigin = window.location.hostname === "localhost"
        ? window.location.origin
        : PRODUCTION_ADMIN_URL;
      const approvalUrl = new URL("/register/approve", appOrigin);
      approvalUrl.searchParams.set("email", candidateEmail);
      const { error: authError } = await createSupabaseBrowserClient({
        flowType: "implicit",
        isSingleton: false,
      }).auth.signInWithOtp({
        email: APPROVER_EMAIL,
        options: { shouldCreateUser: true, emailRedirectTo: approvalUrl.toString() },
      });
      if (authError) {
        setError("Chưa gửi được email xác nhận. Vui lòng thử lại sau hoặc kiểm tra cấu hình email Supabase.");
        return;
      }
      setNotice(`Đã gửi liên kết xác nhận tới ${APPROVER_EMAIL}. Mở email và bấm liên kết để duyệt tài khoản.`);
    } catch {
      setError("Không kết nối được dịch vụ xác nhận. Vui lòng thử lại sau.");
    } finally { setBusy(false); }
  }

  return <main className="login-wrap"><section className="login-card" aria-labelledby="register-title">
    <div className="brand-mark">🌰 NHÀ HẠT DẺ</div>
    <p className="eyebrow">ĐĂNG KÝ QUẢN TRỊ</p>
    <h1 id="register-title">Tạo tài khoản Admin</h1>
    <p className="muted">Mỗi tài khoản mới cần được xác nhận từ email gốc của quán.</p>
    <form action={requestApproval} className="login-fields">
      <label>Email tài khoản Admin<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <p className="fine-print">Liên kết xác nhận sẽ gửi tới <b>{APPROVER_EMAIL}</b>. Sau khi được duyệt, email đăng ký sẽ nhận lời mời để tự đặt mật khẩu.</p>
      {error && <p className="notice error" role="alert">{error}</p>}
      {notice && <p className="notice warning" role="status">{notice}</p>}
      <button className="button primary full" disabled={busy}>{busy ? "Đang gửi email…" : "Gửi xác nhận tới email gốc"}</button>
    </form>
    <p className="login-link"><a href="/login">Quay lại đăng nhập</a></p>
  </section></main>;
}

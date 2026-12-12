"use client";

import { useState } from "react";
import { createSupabaseBrowserClient } from "@nha-hat-de/shared/supabase/client";

const PRODUCTION_ADMIN_URL = "https://nhahatde-v1vu.vercel.app";

export default function ResetPasswordPage() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function requestReset(formData: FormData) {
    const email = String(formData.get("email") ?? "").trim().toLowerCase();
    setBusy(true); setNotice(""); setError("");
    try {
      const supabase = createSupabaseBrowserClient({ flowType: "implicit", isSingleton: false });
      const redirectTo = new URL("/set-password", window.location.hostname === "localhost" ? window.location.origin : PRODUCTION_ADMIN_URL).toString();
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
      if (resetError) {
        setError(resetError.code === "over_email_send_rate_limit" || resetError.code === "over_request_rate_limit"
          ? "Bạn vừa yêu cầu email gần đây. Hãy chờ một lúc rồi thử lại."
          : "Chưa gửi được email khôi phục. Vui lòng thử lại sau.");
        return;
      }
      // Use the same response whether the email exists, avoiding account enumeration.
      setNotice("Nếu email thuộc tài khoản, Supabase sẽ gửi liên kết đặt lại mật khẩu. Hãy kiểm tra hộp thư và thư mục Spam.");
    } catch { setError("Không kết nối được dịch vụ xác thực. Vui lòng thử lại sau."); }
    finally { setBusy(false); }
  }

  return <main className="login-wrap"><form action={requestReset} className="login-card">
    <div className="brand-mark">🌰 NHÀ HẠT DẺ</div>
    <p className="eyebrow">KHÔI PHỤC TÀI KHOẢN</p>
    <h1>Đặt lại mật khẩu</h1>
    <p className="muted">Nhập email Owner để nhận liên kết đặt mật khẩu mới.</p>
    <label>Email<input name="email" type="email" autoComplete="email" required/></label>
    {error && <p className="notice error" role="alert">{error}</p>}
    {notice && <p className="notice warning" role="status">{notice}</p>}
    <button className="button primary full" disabled={busy}>{busy ? "Đang gửi…" : "Gửi liên kết khôi phục"}</button>
    <p className="login-link"><a href="/login">Quay lại đăng nhập</a></p>
  </form></main>;
}

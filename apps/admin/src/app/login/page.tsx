"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@nha-hat-de/shared/supabase/client";
export default function LoginPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function login(formData: FormData) {
    setBusy(true); setError("");
    try {
      const { error: authError } = await createSupabaseBrowserClient().auth.signInWithPassword({ email: String(formData.get("email") ?? "").trim(), password: String(formData.get("password") ?? "") });
      if (authError) {
        const code = authError.code?.toLowerCase() ?? "";
        if (code === "email_not_confirmed") {
          setError("Email này chưa được xác nhận. Hãy hoàn tất liên kết mời trong hộp thư trước khi đăng nhập.");
        } else if (code === "invalid_credentials") {
          setError("Supabase từ chối thông tin đăng nhập (invalid_credentials). Kiểm tra đúng email tài khoản và mật khẩu đã đặt cho tài khoản này.");
        } else if (code === "over_request_rate_limit" || code === "too_many_requests") {
          setError("Đăng nhập đã thử quá nhiều lần. Chờ ít phút rồi thử lại.");
        } else if (code === "user_banned") {
          setError("Tài khoản đang bị tạm khóa. Liên hệ chủ dự án để kiểm tra.");
        } else {
          setError(`Supabase không xác thực được tài khoản (${code || authError.name}). ${authError.message}`);
        }
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch { setError("Chưa kết nối được Supabase. Kiểm tra cấu hình local của ứng dụng Admin."); }
    finally { setBusy(false); }
  }
  return <main className="login-wrap"><form action={login} className="login-card"><div className="brand-mark">🌰 NHÀ HẠT DẺ</div><p className="eyebrow">KHÔNG GIAN QUẢN TRỊ</p><h1>Chào mừng trở lại</h1><p className="muted">Đăng nhập bằng tài khoản Owner đã được cấp.</p><label>Email<input name="email" type="email" autoComplete="username" required /></label><label>Mật khẩu<input name="password" type="password" autoComplete="current-password" required /></label>{error&&<p className="notice error" role="alert">{error}</p>}<button className="button primary full" disabled={busy}>{busy?"Đang xác thực…":"Đăng nhập"}</button><p className="login-link"><a href="/reset-password">Quên mật khẩu?</a></p></form></main>;
}

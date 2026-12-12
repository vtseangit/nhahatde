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
      if (authError) { setError("Đăng nhập thất bại. Kiểm tra thông tin tài khoản Owner."); return; }
      router.push("/dashboard");
      router.refresh();
    } catch { setError("Chưa kết nối được Supabase. Kiểm tra cấu hình local của ứng dụng Admin."); }
    finally { setBusy(false); }
  }
  return <main className="login-wrap"><nav className="login-top-actions" aria-label="Điều hướng tài khoản"><span>NHÀ HẠT DẺ · ADMIN</span><a className="button primary" href="/register">Đăng ký Admin</a></nav><form action={login} className="login-card"><div className="brand-mark">🌰 NHÀ HẠT DẺ</div><p className="eyebrow">KHÔNG GIAN QUẢN TRỊ</p><h1>Chào mừng trở lại</h1><p className="muted">Đăng nhập bằng tài khoản Owner đã được cấp.</p><label>Email<input name="email" type="email" autoComplete="username" required /></label><label>Mật khẩu<input name="password" type="password" autoComplete="current-password" required /></label>{error&&<p className="notice error" role="alert">{error}</p>}<button className="button primary full" disabled={busy}>{busy?"Đang xác thực…":"Đăng nhập"}</button><p className="login-link">Chưa có tài khoản Admin? <a href="/register">Đăng ký có xác nhận</a></p></form></main>;
}

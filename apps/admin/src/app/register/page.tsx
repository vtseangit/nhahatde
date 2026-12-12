"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@nha-hat-de/shared/supabase/client";

const APPROVER_EMAIL = "trfvws@gmail.com";

export default function RegisterPage() {
  const router = useRouter();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function requestCode(formData: FormData) {
    const candidateEmail = String(formData.get("email") ?? "").trim().toLowerCase();
    if (!candidateEmail || candidateEmail === APPROVER_EMAIL) {
      setError("Nhập email muốn đăng ký Admin. Email nhận mã xác nhận không dùng để đăng ký.");
      return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: authError } = await createSupabaseBrowserClient().auth.signInWithOtp({
        email: APPROVER_EMAIL,
        options: { shouldCreateUser: true },
      });
      if (authError) {
        setError("Chưa gửi được mã xác nhận. Kiểm tra cấu hình email của Supabase rồi thử lại.");
        return;
      }
      setEmail(candidateEmail);
      setStep("code");
      setNotice(`Mã xác nhận đã được gửi tới ${APPROVER_EMAIL}.`);
    } catch {
      setError("Không kết nối được dịch vụ xác nhận. Vui lòng thử lại sau.");
    } finally { setBusy(false); }
  }

  async function confirmCode(formData: FormData) {
    const token = String(formData.get("code") ?? "").trim();
    if (!/^\d{6}$/.test(token)) { setError("Mã xác nhận gồm 6 chữ số."); return; }
    setBusy(true); setError(""); setNotice("");
    const supabase = createSupabaseBrowserClient();
    try {
      const { error: verifyError } = await supabase.auth.verifyOtp({ email: APPROVER_EMAIL, token, type: "email" });
      if (verifyError) { setError("Mã không đúng hoặc đã hết hạn. Hãy kiểm tra email rồi thử lại."); return; }
      const response = await fetch("/api/admin-registration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = await response.json() as { message?: string };
      if (!response.ok) { setError(result.message ?? "Chưa hoàn tất đăng ký. Vui lòng thử lại."); return; }
      setNotice(result.message ?? "Đã gửi lời mời tới email đăng ký.");
      await supabase.auth.signOut({ scope: "local" });
      window.setTimeout(() => router.replace("/login"), 1800);
    } catch {
      setError("Không hoàn tất được đăng ký. Vui lòng thử lại sau.");
    } finally { setBusy(false); }
  }

  async function resendCode() {
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: authError } = await createSupabaseBrowserClient().auth.signInWithOtp({
        email: APPROVER_EMAIL,
        options: { shouldCreateUser: true },
      });
      if (authError) setError("Chưa gửi lại được mã. Hãy chờ một chút rồi thử lại.");
      else setNotice(`Đã gửi mã mới tới ${APPROVER_EMAIL}.`);
    } catch { setError("Chưa gửi lại được mã. Vui lòng thử lại sau."); }
    finally { setBusy(false); }
  }

  return <main className="login-wrap"><section className="login-card" aria-labelledby="register-title">
    <div className="brand-mark">🌰 NHÀ HẠT DẺ</div>
    <p className="eyebrow">ĐĂNG KÝ QUẢN TRỊ</p>
    <h1 id="register-title">Tạo tài khoản Admin</h1>
    <p className="muted">Mỗi tài khoản mới cần mã xác nhận gửi tới email gốc của quán.</p>
    {step === "email" ? <form action={requestCode} className="login-fields">
      <label>Email tài khoản Admin<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <p className="fine-print">Mã xác nhận sẽ gửi tới <b>{APPROVER_EMAIL}</b>. Sau khi được duyệt, email đăng ký sẽ nhận liên kết đặt mật khẩu.</p>
      {error && <p className="notice error" role="alert">{error}</p>}
      <button className="button primary full" disabled={busy}>{busy ? "Đang gửi mã…" : "Gửi mã xác nhận"}</button>
    </form> : <form action={confirmCode} className="login-fields">
      <p className="notice warning">{notice || `Nhập mã 6 chữ số trong email gửi tới ${APPROVER_EMAIL}.`}</p>
      <label>Mã xác nhận<input name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus /></label>
      {error && <p className="notice error" role="alert">{error}</p>}
      <button className="button primary full" disabled={busy}>{busy ? "Đang xác nhận…" : "Xác nhận và gửi lời mời"}</button>
      <button className="button secondary full" type="button" disabled={busy} onClick={resendCode}>Gửi lại mã</button>
    </form>}
    <p className="login-link"><a href="/login">Quay lại đăng nhập</a></p>
  </section></main>;
}

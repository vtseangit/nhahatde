"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@nha-hat-de/shared/supabase/client";

export default function SetPasswordPage() {
  const router = useRouter();
  // Invite links can be opened from a different device than the one that requested
  // the invitation, so use the URL-fragment session instead of a local PKCE verifier.
  const supabase = useMemo(() => createSupabaseBrowserClient({ flowType: "implicit", isSingleton: false }), []);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [linkMessage, setLinkMessage] = useState("Liên kết chưa được xác minh hoặc đã hết hạn. Hãy yêu cầu một liên kết đặt lại mật khẩu mới.");

  useEffect(() => {
    let active = true;
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setReady(Boolean(session));
    });

    void (async () => {
      // Some Supabase email templates/flow settings return a PKCE `code` query
      // parameter instead of an implicit access token in the URL fragment.
      const url = new URL(window.location.href);
      const code = url.searchParams.get("code");
      if (code) {
        const pkceClient = createSupabaseBrowserClient({ flowType: "pkce", isSingleton: false });
        const { error: exchangeError } = await pkceClient.auth.exchangeCodeForSession(code);
        if (exchangeError && active) {
          setLinkMessage("Liên kết đã hết hạn hoặc không còn hợp lệ. Hãy gửi yêu cầu đặt lại mật khẩu mới.");
        }
        url.searchParams.delete("code");
        window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
      }

      const { data, error: sessionError } = await supabase.auth.getSession();
      if (active) {
        setReady(Boolean(data.session));
        if (sessionError) setLinkMessage("Không xác minh được liên kết. Hãy gửi yêu cầu đặt lại mật khẩu mới.");
      }
    })();

    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  async function savePassword(formData: FormData) {
    const password = String(formData.get("password") ?? "");
    const confirmation = String(formData.get("confirmation") ?? "");
    if (password.length < 10) { setError("Mật khẩu cần có ít nhất 10 ký tự."); return; }
    if (password !== confirmation) { setError("Hai mật khẩu chưa trùng khớp."); return; }
    setBusy(true); setError("");
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) { setError("Liên kết có thể đã hết hạn. Hãy yêu cầu gửi lại lời mời."); return; }
      router.replace("/dashboard");
      router.refresh();
    } catch { setError("Chưa đặt được mật khẩu. Vui lòng thử lại."); }
    finally { setBusy(false); }
  }

  return <main className="login-wrap"><section className="login-card" aria-labelledby="password-title">
    <div className="brand-mark">🌰 NHÀ HẠT DẺ</div>
    <p className="eyebrow">HOÀN TẤT TÀI KHOẢN</p>
    <h1 id="password-title">Đặt mật khẩu Admin</h1>
    <p className="muted">Tạo mật khẩu riêng để đăng nhập vào trang quản trị.</p>
    {ready ? <form action={savePassword} className="login-fields">
      <label>Mật khẩu mới<input name="password" type="password" autoComplete="new-password" minLength={10} required /></label>
      <label>Nhập lại mật khẩu<input name="confirmation" type="password" autoComplete="new-password" minLength={10} required /></label>
      {error && <p className="notice error" role="alert">{error}</p>}
      <button className="button primary full" disabled={busy}>{busy ? "Đang lưu…" : "Lưu mật khẩu"}</button>
    </form> : <div><p className="notice warning">{linkMessage}</p><a className="button primary full login-button-link" href="/reset-password">Gửi liên kết đặt lại mật khẩu</a><p className="login-link"><a href="/login">Về trang đăng nhập</a></p></div>}
  </section></main>;
}

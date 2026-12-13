"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@nha-hat-de/shared/supabase/client";

export default function ConfirmRecoveryPage() {
  const router = useRouter();
  const supabase = useMemo(() => createSupabaseBrowserClient({ isSingleton: false }), []);
  const [tokenHash, setTokenHash] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const url = new URL(window.location.href);
    const type = url.searchParams.get("type");
    const token = url.searchParams.get("token_hash");

    if (type === "recovery" && token) {
      setTokenHash(token);
      // Keep the one-time token out of the address bar after reading it.
      url.searchParams.delete("token_hash");
      window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
    } else {
      setError("Liên kết khôi phục không hợp lệ. Hãy yêu cầu gửi liên kết mới.");
    }
  }, []);

  async function continueRecovery() {
    if (!tokenHash || busy) return;
    setBusy(true);
    setError("");
    try {
      const { error: verifyError } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: "recovery",
      });
      if (verifyError) {
        setError("Liên kết đã được dùng, hết hạn hoặc không hợp lệ. Hãy yêu cầu gửi liên kết mới.");
        return;
      }
      router.replace("/set-password");
      router.refresh();
    } catch {
      setError("Chưa xác minh được liên kết. Vui lòng thử lại hoặc yêu cầu liên kết mới.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="login-wrap"><section className="login-card" aria-labelledby="confirm-title">
    <div className="brand-mark">🌰 NHÀ HẠT DẺ</div>
    <p className="eyebrow">XÁC MINH KHÔI PHỤC</p>
    <h1 id="confirm-title">Tiếp tục đặt lại mật khẩu</h1>
    <p className="muted">Bấm nút bên dưới để xác nhận liên kết email và mở biểu mẫu tạo mật khẩu mới.</p>
    {error && <p className="notice error" role="alert">{error}</p>}
    {tokenHash ? <button className="button primary full" onClick={continueRecovery} disabled={busy}>
      {busy ? "Đang xác minh…" : "Xác minh và tiếp tục"}
    </button> : <a className="button primary full login-button-link" href="/reset-password">Gửi liên kết mới</a>}
    <p className="login-link"><a href="/login">Về trang đăng nhập</a></p>
  </section></main>;
}

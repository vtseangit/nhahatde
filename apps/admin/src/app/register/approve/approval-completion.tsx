"use client";

import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@nha-hat-de/shared/supabase/client";

const APPROVER_EMAIL = "trfvws@gmail.com";

export default function ApprovalCompletion({ email }: { email: string }) {
  const [message, setMessage] = useState("Đang xác minh email gốc…");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // Gmail can open this approval link on a different browser/device from registration.
    // Implicit flow returns the verified session in the URL fragment, so no local PKCE
    // verifier from the requesting browser is required. Keep it isolated from Admin's PKCE client.
    const supabase = createSupabaseBrowserClient({ flowType: "implicit", isSingleton: false });
    let active = true;
    let submitted = false;
    let processing = false;

    async function completeApproval() {
      if (submitted || processing) return;
      processing = true;
      setMessage("Đang xác minh email gốc…");
      const params = new URLSearchParams(window.location.search);
      const authError = params.get("error_description") ?? params.get("error");
      if (authError) {
        submitted = true;
        setFailed(true);
        setMessage("Liên kết xác nhận đã hết hạn hoặc không hợp lệ. Hãy quay lại trang đăng ký để gửi liên kết mới.");
        processing = false;
        return;
      }

      let { data: { session } } = await supabase.auth.getSession();
      // PKCE links normally exchange their code during client initialization. Retry explicitly
      // here in case the browser initialized before the callback URL was fully hydrated.
      const code = params.get("code");
      if (!session && code) {
        const { data, error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) {
          submitted = true;
          setFailed(true);
          setMessage("Không xác minh được liên kết. Hãy quay lại trang đăng ký để gửi liên kết mới.");
          processing = false;
          return;
        }
        session = data.session;
      }
      if (!active) { processing = false; return; }
      if (!session) {
        submitted = true;
        setFailed(true);
        setMessage("Không tìm thấy phiên xác minh trong liên kết. Hãy quay lại trang đăng ký và gửi liên kết mới.");
        processing = false;
        return;
      }

      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (!active) { processing = false; return; }
      if (userError || !user) {
        submitted = true;
        setFailed(true);
        setMessage("Phiên xác minh không còn hợp lệ. Hãy quay lại trang đăng ký và gửi liên kết mới.");
        processing = false;
        return;
      }
      if (user.email?.toLowerCase() !== APPROVER_EMAIL || !user.email_confirmed_at) {
        submitted = true;
        setFailed(true);
        setMessage("Email xác nhận không khớp email gốc của quán. Hãy quay lại trang đăng ký và gửi liên kết mới.");
        await supabase.auth.signOut({ scope: "local" });
        processing = false;
        return;
      }

      submitted = true;
      try {
        const response = await fetch("/api/admin-registration", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        });
        const result = await response.json() as { message?: string };
        if (!response.ok) {
          setFailed(true);
          setMessage(result.message ?? "Chưa hoàn tất được đăng ký. Hãy gửi lại yêu cầu sau.");
        } else {
          setMessage(result.message ?? "Đã duyệt. Kiểm tra email tài khoản mới để đặt mật khẩu.");
        }
      } catch {
        setFailed(true);
        setMessage("Không kết nối được máy chủ Admin. Hãy thử lại sau.");
      } finally {
        await supabase.auth.signOut({ scope: "local" });
        processing = false;
      }
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED") {
        window.setTimeout(() => { void completeApproval(); }, 0);
      }
    });
    void completeApproval();
    return () => { active = false; subscription.unsubscribe(); };
  }, [email]);

  return <main className="login-wrap"><section className="login-card" aria-live="polite">
    <div className="brand-mark">🌰 NHÀ HẠT DẺ</div>
    <p className="eyebrow">XÁC NHẬN ĐĂNG KÝ</p>
    <h1>{failed ? "Chưa duyệt được" : "Đang hoàn tất"}</h1>
    <p className={failed ? "notice error" : "notice warning"}>{message}</p>
    <a className="button primary full login-button-link" href={failed ? "/register" : "/login"}>{failed ? "Quay lại đăng ký" : "Về trang đăng nhập"}</a>
  </section></main>;
}

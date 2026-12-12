"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

const messages: Record<string, string> = {
  ok: "Đã lưu thay đổi.",
  "1": "Đã lưu và xác minh QR chuyển khoản.",
  created: "Đã tạo món nháp.",
  updated: "Đã lưu thông tin món và ảnh.",
};

export default function ActionToast() {
  const searchParams = useSearchParams();
  const saved = searchParams.get("saved");
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const toastId = searchParams.get("toast") ?? saved;

  useEffect(() => {
    if (!saved || !messages[saved] || !toastId) return;
    const timeout = window.setTimeout(() => setDismissedId(toastId), 4500);
    return () => window.clearTimeout(timeout);
  }, [saved, toastId]);

  if (!saved || !messages[saved] || !toastId || dismissedId === toastId) return null;

  return (
    <div className="action-toast" role="status" aria-live="polite">
      <span className="action-toast__icon" aria-hidden="true">✓</span>
      <span>{messages[saved]}</span>
      <button type="button" aria-label="Đóng thông báo" onClick={() => setDismissedId(toastId)}>×</button>
    </div>
  );
}

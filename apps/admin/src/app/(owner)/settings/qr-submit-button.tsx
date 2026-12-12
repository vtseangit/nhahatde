"use client";

import { useFormStatus } from "react-dom";

export default function QrSubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button className="button primary" type="submit" disabled={pending}>
      {pending ? "Đang đọc và xác minh QR…" : "Lưu và xác minh QR"}
    </button>
  );
}

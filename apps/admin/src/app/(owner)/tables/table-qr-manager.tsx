"use client";

import { useMemo, useState } from "react";
import { BrowserQRCodeSvgWriter } from "@zxing/library/esm/browser";
import { createSupabaseBrowserClient } from "@nha-hat-de/shared/supabase/client";

const CUSTOMER_ORIGIN = process.env.NEXT_PUBLIC_CUSTOMER_SITE_URL ?? "https://nhahatde.vercel.app";

export function TableQrManager({ tableId, tableName, issuedAt, revokedAt }: { tableId: string; tableName: string; issuedAt: string | null; revokedAt: string | null }) {
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [showPrintView, setShowPrintView] = useState(false);
  const origin = useMemo(() => { try { const u = new URL(CUSTOMER_ORIGIN); return u.protocol === "https:" || u.hostname === "localhost" ? u.origin : null; } catch { return null; } }, []);
  const target = token && origin ? `${origin}/#table=${token}` : null;
  const svg = useMemo(() => {
    if (!target) return null;
    try {
      const element = new BrowserQRCodeSvgWriter().write(target, 420, 420);
      element.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      element.setAttribute("role", "img");
      element.setAttribute("aria-label", `Mã QR đặt món ${tableName}`);
      return new XMLSerializer().serializeToString(element);
    } catch { return null; }
  }, [target, tableName]);
  const active = Boolean(issuedAt) && (!revokedAt || new Date(issuedAt!).getTime() > new Date(revokedAt).getTime());
  const safeTableName = tableName.replace(/[^a-z0-9_-]/gi, "-");

  async function rotate() {
    setBusy(true); setMessage("");
    try {
      const { data, error } = await createSupabaseBrowserClient().rpc("rotate_table_qr", { p_table_id: tableId });
      if (error || typeof data !== "string" || !/^[a-f0-9]{64}$/.test(data)) throw new Error("Không thể cấp QR. Kiểm tra quyền Owner và migration.");
      setToken(data); setShowPrintView(true); setMessage("QR mới đã cấp. Hãy in và thay mã cũ tại bàn.");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Không thể cấp QR."); }
    finally { setBusy(false); }
  }

  async function revoke() {
    if (!window.confirm(`Thu hồi QR của ${tableName}? Mã đã in sẽ không đặt được đơn tại bàn.`)) return;
    setBusy(true); setMessage("");
    try {
      const { error } = await createSupabaseBrowserClient().rpc("revoke_table_qr", { p_table_id: tableId });
      if (error) throw new Error("Không thể thu hồi QR. Kiểm tra quyền Owner và migration.");
      setToken(null); setShowPrintView(false); setMessage("QR đã bị thu hồi.");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Không thể thu hồi QR."); }
    finally { setBusy(false); }
  }

  async function downloadPng() {
    if (!svg) return;
    let svgUrl: string | null = null;
    let pngUrl: string | null = null;
    try {
      const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      svgUrl = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.src = svgUrl;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 1200; canvas.height = 1200;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Trình duyệt không tạo được ảnh PNG.");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Không xuất được PNG.")), "image/png"));
      pngUrl = URL.createObjectURL(png);
      const anchor = document.createElement("a");
      anchor.href = pngUrl; anchor.download = `Nha_Hat_De-${safeTableName}-QR.png`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      setMessage("Đã tải PNG QR độ phân giải cao.");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Không tải được PNG."); }
    finally {
      if (svgUrl) URL.revokeObjectURL(svgUrl);
      // Keep the download URL alive long enough for the browser to start saving the file.
      if (pngUrl) window.setTimeout(() => URL.revokeObjectURL(pngUrl!), 60_000);
    }
  }

  return <section className="table-qr-manager" aria-label={`QR bàn ${tableName}`}>
    <div className="table-qr-status"><strong>QR đặt món</strong><span className={`qr-status-badge ${active ? "is-active" : ""}`}>{active ? "Đã cấp" : "Chưa cấp"}</span></div>
    {active && !token && <small>Token bảo mật chỉ hiển thị khi cấp mã. Nếu cần bản mới, tạo lại sẽ thu hồi mã đang in.</small>}
    {!origin && <small>Thiếu NEXT_PUBLIC_CUSTOMER_SITE_URL hợp lệ để tạo QR.</small>}
    <div className="session-actions"><button type="button" className="button tiny" disabled={busy || !origin} onClick={rotate}>{busy ? "Đang xử lý…" : active ? "Tạo lại QR" : "Cấp QR"}</button>{active && <button type="button" className="button secondary tiny" disabled={busy} onClick={revoke}>Thu hồi</button>}</div>
    {svg && <div className="table-qr-preview"><div className="table-qr-thumb" dangerouslySetInnerHTML={{ __html: svg }} /><button type="button" className="button secondary tiny" onClick={() => setShowPrintView(true)}>Xem, tải và in QR</button></div>}
    {message && <small role="status">{message}</small>}
    {svg && showPrintView && <div className="table-qr-dialog-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setShowPrintView(false); }}>
      <section className="table-qr-dialog" role="dialog" aria-modal="true" aria-labelledby={`qr-title-${tableId}`}>
        <button type="button" className="table-qr-close" aria-label="Đóng" onClick={() => setShowPrintView(false)}>×</button>
        <div className="table-qr-print" id={`qr-print-${tableId}`}>
          <p className="qr-print-brand">🌰 NHÀ HẠT DẺ</p>
          <h2 id={`qr-title-${tableId}`}>Quét mã để gọi món</h2>
          <p className="qr-print-table">{tableName}</p>
          <div className="table-qr-large" dangerouslySetInnerHTML={{ __html: svg }} />
          <p className="qr-print-help">Mở camera điện thoại và quét mã để xem thực đơn.</p>
        </div>
        <div className="table-qr-dialog-actions"><button type="button" className="button secondary" onClick={downloadPng}>Tải PNG để in</button><button type="button" className="button primary" onClick={() => window.print()}>In QR</button></div>
      </section>
    </div>}
  </section>;
}

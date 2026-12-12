"use client";

import { useMemo, useState } from "react";
import { BrowserQRCodeSvgWriter } from "@zxing/library/esm/browser";
import { createSupabaseBrowserClient } from "@nha-hat-de/shared/supabase/client";

const CUSTOMER_ORIGIN = process.env.NEXT_PUBLIC_CUSTOMER_SITE_URL ?? "https://nhahatde.vercel.app";

export function TableQrManager({tableId,tableName,issuedAt,revokedAt}:{tableId:string;tableName:string;issuedAt:string|null;revokedAt:string|null}) {
  const [token,setToken]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const origin=useMemo(()=>{try{const u=new URL(CUSTOMER_ORIGIN);return u.protocol==="https:"||u.hostname==="localhost"?u.origin:null;}catch{return null;}},[]);
  const target=token&&origin?`${origin}/#table=${token}`:null;
  const svg=useMemo(()=>{if(!target)return null;try{return new BrowserQRCodeSvgWriter().write(target,320,320).outerHTML;}catch{return null;}},[target]);
  const active=Boolean(issuedAt)&&(!revokedAt||new Date(issuedAt!).getTime()>new Date(revokedAt).getTime());

  async function rotate(){setBusy(true);setMessage("");try{const {data,error}=await createSupabaseBrowserClient().rpc("rotate_table_qr",{p_table_id:tableId});if(error||typeof data!=="string"||!/^[a-f0-9]{64}$/.test(data))throw new Error("Không thể cấp QR. Kiểm tra quyền Owner và migration local/hosted.");setToken(data);setMessage("QR mới đã cấp; QR cũ bị thu hồi. Hãy tải PNG và thay mã in tại bàn.");}catch(e){setMessage(e instanceof Error?e.message:"Không thể cấp QR.");}finally{setBusy(false);}}
  async function revoke(){if(!window.confirm(`Thu hồi QR của ${tableName}? Mã đã in sẽ không đặt được đơn tại bàn.`))return;setBusy(true);setMessage("");try{const {error}=await createSupabaseBrowserClient().rpc("revoke_table_qr",{p_table_id:tableId});if(error)throw new Error("Không thể thu hồi QR. Kiểm tra quyền Owner và migration.");setToken(null);setMessage("QR đã bị thu hồi.");}catch(e){setMessage(e instanceof Error?e.message:"Không thể thu hồi QR.");}finally{setBusy(false);}}
  async function downloadPng(){if(!svg)return;const blob=new Blob([svg],{type:"image/svg+xml;charset=utf-8"});const url=URL.createObjectURL(blob);try{const img=new Image();img.src=url;await img.decode();const canvas=document.createElement("canvas");canvas.width=960;canvas.height=960;const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Trình duyệt không tạo được ảnh PNG.");ctx.fillStyle="#fff";ctx.fillRect(0,0,960,960);ctx.drawImage(img,0,0,960,960);const png=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error("Không xuất được PNG.")),"image/png"));const a=document.createElement("a");a.href=URL.createObjectURL(png);a.download=`Nha_Hat_De-${tableName.replace(/[^a-z0-9_-]/gi,"-")}-QR.png`;a.click();URL.revokeObjectURL(a.href);}catch(e){setMessage(e instanceof Error?e.message:"Không tải được PNG.");}finally{URL.revokeObjectURL(url);}}

  return <section className="table-qr-manager" aria-label={`QR bàn ${tableName}`}>
    <strong>QR đặt món: {active?"đã cấp":"chưa cấp"}</strong>
    {active&&!token&&<small>Token chỉ được hiển thị một lần lúc cấp. Tạo lại sẽ thu hồi QR đang in.</small>}
    {!origin&&<small>Thiếu NEXT_PUBLIC_CUSTOMER_SITE_URL hợp lệ để tạo QR.</small>}
    <div className="session-actions"><button type="button" className="button tiny" disabled={busy||!origin} onClick={rotate}>{busy?"Đang xử lý…":active?"Tạo lại QR":"Cấp QR"}</button>{active&&<button type="button" className="button tiny" disabled={busy} onClick={revoke}>Thu hồi QR</button>}</div>
    {svg&&<div className="table-qr-preview"><div dangerouslySetInnerHTML={{__html:svg}}/><button type="button" className="button secondary tiny" onClick={downloadPng}>Tải QR PNG để in</button></div>}
    {message&&<small role="status">{message}</small>}
  </section>;
}

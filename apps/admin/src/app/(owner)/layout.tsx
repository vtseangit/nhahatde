import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getStoreOwnerAccess } from "@nha-hat-de/shared/supabase/auth";
import { logout } from "./actions";

const nav = [["/dashboard","Tổng quan","◫"],["/pos","Bán hàng POS","＋"],["/orders","Đơn hàng","▤"],["/catalog","Thực đơn","◈"],["/tables","Bàn","▦"],["/inventory","Kho nguyên liệu","▧"],["/customers","Khách hàng","♧"],["/reports","Thu chi & báo cáo","⌁"],["/settings","Cài đặt","⚙"]];
async function OwnerFrame({ children }: { children: React.ReactNode }) {
  const access = await getStoreOwnerAccess();
  if (access.status === "unauthenticated") redirect("/login");
  if (access.status === "forbidden") redirect("/unauthorized");
  if (access.status === "unavailable") redirect("/setup-required");
  return <div className="admin-shell"><aside className="sidebar"><Link href="/dashboard" className="brand"><span className="brand-icon">🌰</span><span>NHÀ HẠT DẺ<small>OWNER CONSOLE</small></span></Link><div className="nav-label">VẬN HÀNH</div><nav>{nav.map(([href,label,icon])=><Link key={href} href={href} className="nav-link"><span>{icon}</span>{label}</Link>)}</nav><div className="sidebar-bottom"><span className="connection-dot"/> Kết nối qua Supabase<div className="owner-chip"><span className="avatar">{(access.owner.email?.[0]??"O").toUpperCase()}</span><span className="owner-email">{access.owner.email??"Owner"}<small>Chủ cửa hàng</small></span><form action={logout}><button className="icon-button" aria-label="Đăng xuất" title="Đăng xuất">↗</button></form></div></div></aside><main className="main-area"><header className="topbar"><span>NHÀ HẠT DẺ <b>/</b> QUẢN TRỊ</span><span className="topbar-right">● <span>Phiên Owner đang hoạt động</span></span></header><div className="content-area">{children}</div></main></div>;
}
export default function OwnerLayout({children}:{children:React.ReactNode}) { return <Suspense fallback={<div className="loading-screen">Đang xác minh phiên Owner…</div>}><OwnerFrame>{children}</OwnerFrame></Suspense>; }

import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ownerAccessRedirectPath } from "@nha-hat-de/shared/supabase/auth";
import { getCachedStoreOwnerAccess } from "@/lib/owner-page";
import { logout } from "./actions";
import { OwnerNavigation } from "./owner-navigation";
import OrderNotifications from "./order-notifications";
import ActionToast from "./action-toast";

async function OwnerFrame({ children }: { children: React.ReactNode }) {
    const access = await getCachedStoreOwnerAccess();
    if (access.status !== "owner") {
        redirect(ownerAccessRedirectPath(access));
    }

    return (
        <div className="admin-shell">
            <aside className="sidebar">
                <Link href="/dashboard" className="brand">
                    <span className="brand-icon">🌰</span>
                    <span>
                        NHÀ HẠT DẺ
                        <small>QUẢN TRỊ CỬA HÀNG</small>
                    </span>
                </Link>
                <div className="nav-label">VẬN HÀNH</div>
                <OwnerNavigation />
                <div className="sidebar-bottom">
                    <span className="connection-dot" /> Dữ liệu cửa hàng
                    <div className="owner-chip">
                        <span className="avatar">
                            {(access.owner.email?.[0] ?? "O").toUpperCase()}
                        </span>
                        <span className="owner-email">
                            {access.owner.email ?? "Chủ cửa hàng"}
                            <small>Chủ cửa hàng</small>
                        </span>
                        <form action={logout}>
                            <button
                                className="icon-button"
                                aria-label="Đăng xuất"
                                title="Đăng xuất"
                            >
                                ↗
                            </button>
                        </form>
                    </div>
                </div>
            </aside>
            <OrderNotifications />
            <ActionToast />
            <main className="main-area">
                <header className="topbar">
                    <span>
                        NHÀ HẠT DẺ <b>/</b> QUẢN TRỊ
                    </span>
                    <span className="topbar-right">
                        ● <span>Đã đăng nhập</span>
                    </span>
                </header>
                <div className="content-area">{children}</div>
            </main>
        </div>
    );
}

export default function OwnerLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <Suspense
            fallback={
                <div className="loading-screen">
                    Đang mở trang quản trị…
                </div>
            }
        >
            <OwnerFrame>{children}</OwnerFrame>
        </Suspense>
    );
}

"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

const nav = [
    ["/dashboard", "Tổng quan", "◫"],
    ["/pos", "Bán hàng tại quán", "＋"],
    ["/orders", "Đơn hàng", "▤"],
    ["/catalog", "Thực đơn", "◈"],
    ["/tables", "Bàn", "▦"],
    ["/customers", "Khách hàng", "♧"],
    ["/reports", "Thu chi & báo cáo", "⌁"],
    ["/settings", "Cài đặt", "⚙"],
] as const;

export function OwnerNavigation() {
    const router = useRouter();
    const pathname = usePathname();
    const warmRoute = (href: string) => router.prefetch(href, { kind: "full" });

    return (
        <nav aria-label="Điều hướng vận hành">
            {nav.map(([href, label, icon]) => (
                <Link
                    key={href}
                    href={href}
                    prefetch={true}
                    className={`nav-link${pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`)) ? " is-active" : ""}`}
                    aria-current={pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`)) ? "page" : undefined}
                    onMouseEnter={() => warmRoute(href)}
                    onFocus={() => warmRoute(href)}
                    onTouchStart={() => warmRoute(href)}
                >
                    <span aria-hidden="true">{icon}</span>
                    {label}
                </Link>
            ))}
        </nav>
    );
}

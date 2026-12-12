"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

const nav = [
    ["/dashboard", "Tổng quan", "◫"],
    ["/pos", "Bán hàng POS", "＋"],
    ["/orders", "Đơn hàng", "▤"],
    ["/catalog", "Thực đơn", "◈"],
    ["/tables", "Bàn", "▦"],
    ["/inventory", "Kho nguyên liệu", "▧"],
    ["/customers", "Khách hàng", "♧"],
    ["/reports", "Thu chi & báo cáo", "⌁"],
    ["/settings", "Cài đặt", "⚙"],
] as const;

export function OwnerNavigation() {
    const router = useRouter();
    const warmRoute = (href: string) => router.prefetch(href);

    return (
        <nav aria-label="Điều hướng vận hành">
            {nav.map(([href, label, icon]) => (
                <Link
                    key={href}
                    href={href}
                    prefetch={false}
                    className="nav-link"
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

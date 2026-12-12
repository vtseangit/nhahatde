"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@nha-hat-de/shared/supabase/client";

type NewOrder = { id: string; order_number: number | string };

export default function OrderNotifications() {
  const router = useRouter();
  const [orders, setOrders] = useState<NewOrder[]>([]);

  useEffect(() => {
    const seen = new Set<string>();
    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel("owner-customer-order-notifications")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "orders", filter: "channel=eq.online" }, (event) => {
        const row = event.new as { id?: string; order_number?: number | string; channel?: string };
        if (!row.id || seen.has(row.id)) return;
        seen.add(row.id);
        const order = { id: row.id, order_number: row.order_number ?? "mới" };
        setOrders((current) => [order, ...current].slice(0, 4));
        if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
          const notice = new Notification(`Có đơn mới #${order.order_number}`, { body: "Nhấn để mở đơn và xử lý." });
          notice.onclick = () => {
            window.focus();
            router.push(`/orders?view=active&focus=${encodeURIComponent(order.id)}&pulse=${Date.now()}`);
            notice.close();
          };
        }
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [router]);

  if (!orders.length) return null;
  return <aside className="order-notifications" aria-label="Đơn hàng mới" aria-live="polite">
    {orders.map((order) => <button key={order.id} type="button" className="order-notification" onClick={() => {
      setOrders((current) => current.filter((item) => item.id !== order.id));
      router.push(`/orders?view=active&focus=${encodeURIComponent(order.id)}&pulse=${Date.now()}`);
    }}>
      <span aria-hidden="true">🔔</span>
      <span><b>Khách vừa đặt đơn #{order.order_number}</b><small>Nhấn để mở đơn và xử lý</small></span>
      <span aria-hidden="true">›</span>
    </button>)}
  </aside>;
}

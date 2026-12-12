"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@nha-hat-de/shared/supabase/client";

export default function OrdersAutoRefresh() {
  const router = useRouter();
  const [realtimeStatus,setRealtimeStatus]=useState<"connecting"|"connected"|"fallback">("connecting");

  useEffect(() => {
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const refreshSoon = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => router.refresh(), 300);
    };
    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel("owner-orders-live-refresh")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, refreshSoon)
      .on("postgres_changes", { event: "*", schema: "public", table: "payments" }, refreshSoon)
      .on("postgres_changes", { event: "*", schema: "public", table: "order_items" }, refreshSoon)
      .subscribe((status) => setRealtimeStatus(status==="SUBSCRIBED"?"connected":status==="CHANNEL_ERROR"||status==="TIMED_OUT"||status==="CLOSED"?"fallback":"connecting"));

    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const interval = setInterval(refreshIfVisible, 10_000);
    document.addEventListener("visibilitychange", refreshIfVisible);

    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshIfVisible);
      void supabase.removeChannel(channel);
    };
  }, [router]);

  return <p className={realtimeStatus==="fallback"?"notice warning":"muted"} role="status">{realtimeStatus==="connected"?"Đã kết nối cập nhật realtime; vẫn kiểm tra dự phòng mỗi 10 giây.":realtimeStatus==="fallback"?"Mất kết nối realtime; danh sách vẫn tự kiểm tra lại mỗi 10 giây.":"Đang kết nối realtime; danh sách kiểm tra dự phòng mỗi 10 giây."}</p>;
}

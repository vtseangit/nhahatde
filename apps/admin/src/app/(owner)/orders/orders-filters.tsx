"use client";

import { useState, useTransition, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { statusLabel } from "../components";

type FilterState = {
  status: string;
  period: string;
  from: string;
  to: string;
  place: string;
  payment: string;
};

export default function OrdersFilters({ status, period, from, to, view, place, payment }: {
  status: string; period: string; from: string; to: string; view: string; place: string; payment: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [filters, setFilters] = useState<FilterState>({ status, period, from, to, place, payment });

  function apply(next: FilterState) {
    setFilters(next);
    const params = new URLSearchParams();
    const values: Record<string, string> = { view, status: next.status, period: next.period, from: next.from, to: next.to, place: next.place, payment: next.payment, page: "0" };
    for (const [key, value] of Object.entries(values)) if (value) params.set(key, value);
    startTransition(() => router.push(`/orders?${params.toString()}`));
  }

  function changeField(event: ChangeEvent<HTMLSelectElement | HTMLInputElement>, field: "status" | "period" | "from" | "to" | "place" | "payment") {
    const value = event.currentTarget.value;
    const next = { ...filters, [field]: value };
    if (field === "period" && value !== "custom") {
      next.from = "";
      next.to = "";
    } else if (field === "from" || field === "to") {
      next.period = "custom";
    }
    apply(next);
  }

  return <>
    <div className="form-row order-filters">
      <label>Trạng thái<select name="status" value={filters.status} onChange={(event) => changeField(event, "status")}>
        <option value="">Tất cả</option>{["placed", "accepted", "preparing", "ready", "completed", "cancelled"].map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}
      </select></label>
      <label>Khoảng thời gian<select name="period" value={filters.period} onChange={(event) => changeField(event, "period")}>
        <option value="custom">Tùy chọn ngày</option><option value="today">Hôm nay</option><option value="this_week">Tuần này</option><option value="last_week">Tuần trước</option><option value="this_month">Tháng này</option><option value="last_month">Tháng trước</option>
      </select></label>
      <label>Từ ngày<input type="date" name="from" value={filters.from} onChange={(event) => changeField(event, "from")}/></label>
      <label>Đến ngày<input type="date" name="to" value={filters.to} onChange={(event) => changeField(event, "to")}/></label>
      <span className="order-filter-feedback" aria-live="polite">{isPending ? "Đang cập nhật danh sách…" : "Danh sách tự cập nhật khi đổi trạng thái hoặc thời gian."}</span>
    </div>

    <fieldset className="order-filter-box">
      <legend>Lọc thêm</legend>
      <div className="order-filter-groups">
        <fieldset className="order-filter-group">
          <legend>Phục vụ</legend>
          <div className="order-filter-options">
            {[["all", "Tất cả"], ["table_1", "Bàn 1"], ["table_2", "Bàn 2"], ["table_3", "Bàn 3"], ["table_4", "Bàn 4"], ["takeaway", "Mang đi"]].map(([value, label]) => <label key={value}>
              <input type="radio" name="place" value={value} checked={filters.place === value} onChange={(event) => changeField(event, "place")}/>{label}
            </label>)}
          </div>
        </fieldset>
        <fieldset className="order-filter-group">
          <legend>Thanh toán</legend>
          <div className="order-filter-options">
            {[["all", "Tất cả"], ["unpaid", "Chưa thanh toán"], ["paid", "Đã thanh toán"]].map(([value, label]) => <label key={value}>
              <input type="radio" name="payment" value={value} checked={filters.payment === value} onChange={(event) => changeField(event, "payment")}/>{label}
            </label>)}
          </div>
        </fieldset>
      </div>
      <p className="order-filter-feedback" aria-live="polite">{isPending ? "Đang cập nhật danh sách…" : "Có thể kết hợp một lựa chọn phục vụ và một lựa chọn thanh toán."}</p>
    </fieldset>
  </>;
}

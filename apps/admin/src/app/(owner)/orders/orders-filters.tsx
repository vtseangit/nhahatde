"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { statusLabel } from "../components";

export default function OrdersFilters({ status, period, from, to, view }: {
  status: string; period: string; from: string; to: string; view: string;
}) {
  const router = useRouter();
  const [selectedPeriod, setSelectedPeriod] = useState(period);
  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    new FormData(event.currentTarget).forEach((value, key) => {
      if (typeof value === "string" && value !== "") params.set(key, value);
    });
    params.set("page", "0");
    router.push(`/orders?${params.toString()}`);
  }
  return <form method="get" className="form-row order-filters" onSubmit={applyFilters}>
    <input type="hidden" name="view" value={view}/>
    <label>Trạng thái<select name="status" defaultValue={status}><option value="">Tất cả</option>{["placed","accepted","preparing","ready","completed","cancelled"].map((value)=><option key={value} value={value}>{statusLabel(value)}</option>)}</select></label>
    <label>Khoảng thời gian<select name="period" value={selectedPeriod} onChange={(event)=>{setSelectedPeriod(event.target.value);if(event.target.value!=="custom")event.currentTarget.form?.requestSubmit();}}><option value="custom">Tùy chọn ngày</option><option value="today">Hôm nay</option><option value="this_week">Tuần này</option><option value="last_week">Tuần trước</option><option value="this_month">Tháng này</option><option value="last_month">Tháng trước</option></select></label>
    <label>Từ ngày<input type="date" name="from" defaultValue={from} onChange={()=>setSelectedPeriod("custom")}/></label>
    <label>Đến ngày (bao gồm)<input type="date" name="to" defaultValue={to} onChange={()=>setSelectedPeriod("custom")}/></label>
    <button className="button secondary tiny" type="submit">Lọc</button>
  </form>;
}

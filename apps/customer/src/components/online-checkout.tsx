"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createSupabaseBrowserClient } from "@nha-hat-de/shared/supabase/client";
import type { CartLine } from "@/lib/cart";
import type { PublicCatalog } from "@/lib/catalog";
import {
    clearOrderIdempotencyKey,
    getOrCreateOrderIdempotencyKey,
} from "@/lib/order-lookup";
import type { BankTransferDetails } from "@/components/storefront";

export type OnlineOrderReceipt = {
    order_number: number | string;
    total_vnd: number | string;
    tracking_token: string;
    payment_method?: "cash" | "bank_transfer";
    fulfillment?: "pickup" | "dine_in";
    bank_transfer_snapshot?: {
        bank_name: string;
        bank_bin: string;
        account_number: string;
        account_holder: string;
        qr_path: string;
    } | null;
    bankTransferSnapshot?: BankTransferDetails;
};
type TrackResult = {
    status?: string;
    fulfillment?: string;
    total_vnd?: number | string;
    currency?: string;
    created_at?: string;
    items?: {
        snapshot?: { product_name?: string; variant_name?: string; preparation_label?: string; item_note?: string | null };
        quantity?: number;
        line_total_vnd?: number | string;
    }[];
    error_code?: string;
};
const money = (value: number) =>
    new Intl.NumberFormat("vi-VN").format(value) + " ₫";

const orderStatusLabel: Record<string, string> = {
    placed: "Mới đặt",
    accepted: "Đã xác nhận",
    preparing: "Đang chuẩn bị",
    ready: "Sẵn sàng",
    completed: "Hoàn thành",
    cancelled: "Đã hủy",
};

export default function OnlineCheckout({
    lines,
    catalog,
    unavailable,
    receipt,
    onOrderCreated,
    bankTransfer,
    tableQr,
    onBalanceChange,
}: {
    lines: CartLine[];
    catalog: PublicCatalog | null;
    unavailable: boolean;
    receipt: OnlineOrderReceipt | null;
    onOrderCreated: (receipt: OnlineOrderReceipt) => void;
    bankTransfer: BankTransferDetails | null;
    tableQr: { token: string; id: string; name: string } | null;
    onBalanceChange: (amount: number | null, tableId: string | null) => void;

}) {
    const idempotency = useRef<{ signature: string; key: string } | null>(null);
    const [fulfillment, setFulfillment] = useState<"pickup" | "dine_in">(
        tableQr ? "dine_in" : "pickup",
    );
    const paymentMethod: "cash" | "bank_transfer" = fulfillment === "pickup" && bankTransfer ? "bank_transfer" : "cash";
    const [tables, setTables] = useState<{ id: string; name: string }[]>([]);
    const [tableId, setTableId] = useState(tableQr?.id ?? "");
    const [tablesLoading, setTablesLoading] = useState(true);
    const [tablesError, setTablesError] = useState("");
    const [tableBalance, setTableBalance] = useState<number | null>(null);
    const [balanceLoading, setBalanceLoading] = useState(false);
    const [balanceError, setBalanceError] = useState("");

    useEffect(() => {
        let active = true;
        void createSupabaseBrowserClient()
            .from("storefront_tables")
            .select("id,name")
            .order("name")
            .then(({ data, error: loadError }) => {
                if (!active) return;
                if (loadError) {
                    setTablesError("Chưa tải được danh sách bàn.");
                    setTables([]);
                } else {
                    const available = (data ?? []) as { id: string; name: string }[];
                    setTables(available);
                    setTableId(current => current || (tableQr && available.some(table => table.id === tableQr.id) ? tableQr.id : ""));
                    setTablesError("");
                }
                setTablesLoading(false);
            });
        return () => { active = false; };
    }, [tableQr]);

    useEffect(() => {
        if (fulfillment !== "dine_in" || !tableId) return;
        let active = true;
        void createSupabaseBrowserClient().rpc("get_storefront_table_balance", { p_table_id: tableId }).then(({ data, error: queryError }) => {
            if (!active) return;
            const result = data as { total_unpaid_vnd?: number | string } | null;
            if (queryError || !result || result.total_unpaid_vnd === undefined) {
                setTableBalance(null); setBalanceError("Chưa tải được số tiền còn lại của bàn.");
                onBalanceChange(null, null);
            } else {
                setTableBalance(Number(result.total_unpaid_vnd)); setBalanceError("");
                onBalanceChange(Number(result.total_unpaid_vnd), tableId);
            }
            setBalanceLoading(false);
        }, () => { if (active) { setTableBalance(null); setBalanceError("Chưa tải được số tiền còn lại của bàn."); onBalanceChange(null, null); setBalanceLoading(false); } });
        return () => { active = false; };
    }, [fulfillment, tableId, onBalanceChange]);

    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!catalog || unavailable) return;
        const data = new FormData(event.currentTarget);
        const guestName = String(data.get("guest_name") ?? "").trim();
        const guestPhone = String(data.get("guest_phone") ?? "").trim();
        const guestEmail = String(data.get("guest_email") ?? "").trim();
        if (!guestName) {
            setError("Vui lòng nhập tên khách.");
            return;
        }
        if (fulfillment === "dine_in" && !tableId) {
            setError("Vui lòng chọn bàn.");
            return;
        }
        if (!guestPhone && !guestEmail) {
            setError("Vui lòng nhập số điện thoại hoặc email để quán có thể liên hệ về đơn.");
            return;
        }
        setBusy(true);
        setError("");
        try {
            const items = lines.map((line) => {
                const product = catalog.products.find(
                    (item) => item.id === line.productId,
                );
                if (!product)
                    throw new Error("Một món không còn trong menu hiện tại.");
                return product.isCombo
                    ? {
                          combo_product_id: product.id,
                          quantity: line.quantity,
                          option_ids: [],
                          preparation_kind: line.preparationKind ?? "default",
                          preparation_label: line.preparationLabel ?? "Mặc định",
                          item_note: line.itemNote ?? "",
                      }
                    : {
                          variant_id: line.variantId,
                          quantity: line.quantity,
                          option_ids: line.options.map((option) => option.id),
                          preparation_kind: line.preparationKind ?? "default",
                          preparation_label: line.preparationLabel ?? "Mặc định",
                          item_note: line.itemNote ?? "",
                      };
            });
            const requestSignature = JSON.stringify([
                items,
                data.get("guest_name"),
                data.get("guest_phone"),
                data.get("guest_email"),
                data.get("note"),
                paymentMethod,
                fulfillment,
                fulfillment === "dine_in" ? tableId : null,
            ]);
            const idempotencyKey =
                idempotency.current?.signature === requestSignature
                    ? idempotency.current.key
                    : await getOrCreateOrderIdempotencyKey(requestSignature);
            idempotency.current = {
                signature: requestSignature,
                key: idempotencyKey,
            };
            const supabase = createSupabaseBrowserClient();
            let { data: result, error: rpcError } = await supabase.rpc(
                "place_online_order",
                {
                    p_items: items,
                    p_fulfillment: fulfillment,
                    p_guest_name: guestName,
                    p_guest_phone: guestPhone || null,
                    p_guest_email:
                        guestEmail || null,
                    p_payment_method: paymentMethod,
                    p_idempotency_key: idempotencyKey,
                    p_note: String(data.get("note") ?? "") || null,
                    p_bank_settings_version:
                        paymentMethod === "bank_transfer"
                            ? bankTransfer?.configVersion
                            : null,
                    p_table_id: fulfillment === "dine_in" ? tableId || null : null,
                },
            );
            // During rollout, newer QR-backed deployments use the QR-token
            // argument while this checkout sends the table-id argument.
            if (rpcError && fulfillment === "pickup" && rpcError.code === "PGRST202") {
                ({ data: result, error: rpcError } = await supabase.rpc(
                    "place_online_order",
                    {
                        p_items: items,
                        p_fulfillment: fulfillment,
                        p_guest_name: guestName,
                        p_guest_phone: guestPhone || null,
                        p_guest_email: guestEmail || null,
                        p_payment_method: paymentMethod,
                        p_idempotency_key: idempotencyKey,
                        p_note: String(data.get("note") ?? "") || null,
                        p_bank_settings_version:
                            paymentMethod === "bank_transfer"
                                ? bankTransfer?.configVersion
                                : null,
                        p_table_qr_token: null,
                    },
                ));
            }
            if (rpcError)
                throw new Error(
                    "Chưa thể gửi đơn. Vui lòng kiểm tra giờ nhận đơn, lựa chọn món và bàn rồi thử lại.",
                );
            const response = result as OnlineOrderReceipt & {
                error_code?: string;
                message?: string;
            };
            if (response.error_code)
                throw new Error(response.message ?? "Đơn chưa được tiếp nhận.");
            if (!response.order_number || !response.tracking_token)
                throw new Error(
                    "Backend trả kết quả không đầy đủ; hãy thử lại cùng giỏ hàng.",
                );
            const snapshot = response.bank_transfer_snapshot;
            const orderBankTransfer = snapshot
                ? {
                      bankName: snapshot.bank_name,
                      bankBin: snapshot.bank_bin,
                      accountNumber: snapshot.account_number,
                      accountHolder: snapshot.account_holder,
                      qrUrl: supabase.storage
                          .from("payment-qr")
                          .getPublicUrl(snapshot.qr_path).data.publicUrl,
                      configVersion: "order-snapshot",
                  }
                : null;
            clearOrderIdempotencyKey();
            idempotency.current = null;
            onOrderCreated({
                ...response,
                payment_method: paymentMethod,
                fulfillment,
                ...(orderBankTransfer
                    ? { bankTransferSnapshot: orderBankTransfer }
                    : {}),
            });
            if (fulfillment === "dine_in" && tableId) {
                void supabase.rpc("get_storefront_table_balance", { p_table_id: tableId }).then(({ data: balanceData, error: balanceQueryError }) => {
                    const updatedBalance = balanceData as { total_unpaid_vnd?: number | string } | null;
                    if (!balanceQueryError && updatedBalance?.total_unpaid_vnd !== undefined) { setTableBalance(Number(updatedBalance.total_unpaid_vnd)); onBalanceChange(Number(updatedBalance.total_unpaid_vnd), tableId); }
                });
            }
        } catch (cause) {
            setError(
                cause instanceof Error
                    ? cause.message
                    : "Không thể gửi đơn lúc này.",
            );
        } finally {
            setBusy(false);
        }
    }

    const placeSelector = <fieldset className="checkout-choice-group"><legend>Chọn hình thức dùng món</legend><div className="checkout-place-options">
        <label className={`checkout-place-choice${fulfillment === "dine_in" ? " is-selected" : ""}`}><input type="radio" name="fulfillment" value="dine_in" checked={fulfillment === "dine_in"} onChange={() => { setFulfillment("dine_in"); setTableBalance(null); setBalanceLoading(Boolean(tableId)); setBalanceError(""); onBalanceChange(null, null); }} /><span><b>Dùng tại quán</b><small>Xem tổng tiền các đơn chưa thanh toán tại bàn</small></span></label>
        <label className={`checkout-place-choice${fulfillment === "pickup" ? " is-selected" : ""}`}><input type="radio" name="fulfillment" value="pickup" checked={fulfillment === "pickup"} onChange={() => { setFulfillment("pickup"); setTableBalance(null); setBalanceLoading(false); setBalanceError(""); onBalanceChange(null, null); }} /><span><b>{bankTransfer ? "Mang đi · thanh toán ngay" : "Mang đi · thanh toán khi nhận"}</b><small>{bankTransfer ? "Gửi đơn xong sẽ hiện QR chuyển khoản cho đơn này" : "Quán chưa cấu hình QR chuyển khoản để trả trước"}</small></span></label>
    </div></fieldset>;
    const tableSelector = <fieldset className="checkout-table-info checkout-choice-group">
        <legend>Chọn bàn</legend>
        {tablesLoading ? <small>Đang tải danh sách bàn…</small> : tablesError ? <small>{tablesError}</small> : !tables.length ? <small>Quán chưa có bàn khả dụng.</small> : <div className="checkout-table-list">{tables.map(table => <label className={`checkout-table-choice${tableId === table.id ? " is-selected" : ""}`} key={table.id}><input type="radio" name="table_id" value={table.id} checked={tableId === table.id} onChange={() => { setTableId(table.id); setTableBalance(null); setBalanceLoading(true); setBalanceError(""); onBalanceChange(null, null); }} /><span><b>{table.name}</b>{tableQr?.id === table.id && <small>Bàn từ mã QR đang quét</small>}</span>{tableId === table.id && <i aria-hidden="true">✓</i>}</label>)}</div>}
        {tableQr && <small className="checkout-qr-table-note">Đã chọn sẵn {tableQr.name}; bạn có thể chọn bàn khác.</small>}
        {tableId && <div className="checkout-balance" aria-live="polite"><span>{tables.find(table => table.id === tableId)?.name ?? "Bàn"} · chưa thanh toán</span><strong>{balanceLoading ? "Đang tính…" : tableBalance === null ? "—" : money(tableBalance)}</strong>{balanceError && <small>{balanceError}</small>}<small>Đây là tiền của các đơn đã gửi trước đó, chưa gồm món trong giỏ.</small></div>}
    </fieldset>;
    return (
        <>
            {receipt ? (
                <section className="checkout-form">
                    <strong>
                        Đơn #{receipt.order_number} đã được tiếp nhận
                    </strong>
                    <p>
                        Hình thức:{" "}
                        {receipt.fulfillment === "dine_in"
                            ? "Dùng tại quán"
                            : "Mang đi"}
                        . Tổng tiền quán xác nhận:{" "}
                        {money(Number(receipt.total_vnd))}. Mã tra cứu bí mật
                        chỉ hiển thị cho bạn:
                    </p>
                    <code className="tracking-token">
                        {receipt.tracking_token}
                    </code>
                    {receipt.payment_method === "bank_transfer" ? (
                        receipt.bankTransferSnapshot ? (
                            <div className="transfer-payment">
                                <h3>
                                    Chuyển khoản ngân hàng · Chờ quán xác nhận
                                </h3>
                                <Image
                                    src={receipt.bankTransferSnapshot.qrUrl}
                                    alt="Mã QR chuyển khoản của NHÀ HẠT DẺ"
                                    width={220}
                                    height={220}
                                    unoptimized
                                />
                                <p>
                                    Ngân hàng:{" "}
                                    <b>
                                        {receipt.bankTransferSnapshot.bankName}
                                    </b>
                                </p>
                                <p>
                                    Số tài khoản:{" "}
                                    <b>
                                        {
                                            receipt.bankTransferSnapshot
                                                .accountNumber
                                        }
                                    </b>
                                </p>
                                <p>
                                    Chủ tài khoản:{" "}
                                    <b>
                                        {
                                            receipt.bankTransferSnapshot
                                                .accountHolder
                                        }
                                    </b>
                                </p>
                                <p>
                                    Số tiền:{" "}
                                    <b>{money(Number(receipt.total_vnd))}</b>
                                </p>
                                <p>
                                    Nội dung: <b>Đơn {receipt.order_number}</b>
                                </p>
                                <p className="muted">
                                    Đơn chỉ được đánh dấu đã thanh toán sau khi
                                    quán kiểm tra tiền vào tài khoản.
                                </p>
                            </div>
                        ) : (
                            <p className="muted">
                                Đơn đã gửi qua chuyển khoản. Với đơn cũ chưa có
                                snapshot hướng dẫn nhận tiền, vui lòng liên hệ
                                cửa hàng trước khi chuyển. Hãy lưu token tra
                                cứu.
                            </p>
                        )
                    ) : (
                        <p className="muted">
                            Hãy lưu token tra cứu. Tiền mặt thanh toán khi nhận
                            món.
                        </p>
                    )}
                    {placeSelector}
                    {fulfillment === "dine_in" && tableSelector}
                </section>
            ) : !lines.length ? (
                <section className="checkout-form checkout-balance-only">
                    <strong>Số tiền cần thanh toán</strong>
                    {placeSelector}
                    {fulfillment === "dine_in" ? tableSelector : <p className="muted">Giỏ hàng chưa có món. Thêm món trước để gửi đơn mang đi.</p>}
                    {fulfillment === "dine_in" && tableId && <p className="muted">Số tiền trên là tổng các khoản chưa thanh toán thuộc phiên của bàn. Nhờ nhân viên đối soát khi thanh toán để cập nhật trạng thái từng đơn.</p>}
                </section>
            ) : (
                <form className="checkout-form" onSubmit={submit}>
                    <strong>Thông tin đặt món</strong>
                    <label>
                        Tên người nhận (bắt buộc)
                        <input
                            name="guest_name"
                            maxLength={120}
                            autoComplete="name"
                            required
                        />
                    </label>

                    <label>
                        Số điện thoại (để trống nếu nhập email)
                        <input name="guest_phone" type="tel" maxLength={32} autoComplete="tel" placeholder="Nhập số điện thoại hoặc để trống nếu dùng email" />
                    </label>
                    {fulfillment === "dine_in" && tableSelector}

                    <label>
                        Email (tùy chọn)
                        <input
                            name="guest_email"
                            type="email"
                            maxLength={254}
                            autoComplete="email"
                        />
                    </label>

                    {placeSelector}

                    {paymentMethod === "bank_transfer" && bankTransfer && (
                        <p className="muted">Sau khi gửi đơn, mã QR sẽ hiển thị đúng số tiền và nội dung chuyển khoản.</p>
                    )}
                    <label>
                        Ghi chú
                        <input name="note" maxLength={500} />
                    </label>
                    {error && (
                        <p className="inline-warning" role="alert">
                            {error}
                        </p>
                    )}
                    <button
                        className="button button--primary button--full"
                        type="submit"
                        disabled={busy || unavailable || !lines.length}
                    >
                        {busy ? "Đang gửi…" : fulfillment === "pickup" && bankTransfer ? "Gửi đơn và thanh toán" : fulfillment === "pickup" ? "Gửi đơn · thanh toán khi nhận" : "Gửi đơn đến quán"}
                    </button>
                    <small>
                        {fulfillment === "dine_in"
                            ? "Nhập số điện thoại hoặc email để quán liên hệ nếu cần. Quán sẽ xác nhận đơn trước khi chuẩn bị."
                            : bankTransfer
                              ? "Nhập số điện thoại hoặc email để quán liên hệ. Chỉ chuyển khoản sau khi mã QR hiển thị; quán sẽ xác nhận khi kiểm tra tiền vào."
                              : "Nhập số điện thoại hoặc email để quán liên hệ. Bạn thanh toán khi nhận món."}
                    </small>
                </form>
            )}
        </>
    );
}

export function OrderTracker({
    receipt,
}: {
    receipt: OnlineOrderReceipt | null;
}) {
    const sessionKey = receipt
        ? `${receipt.order_number}:${receipt.tracking_token}`
        : "empty";
    return <OrderTrackerForm key={sessionKey} receipt={receipt} />;
}

function OrderTrackerForm({ receipt }: { receipt: OnlineOrderReceipt | null }) {
    const [trackingToken, setTrackingToken] = useState(
        () => receipt?.tracking_token ?? "",
    );
    const [tracking, setTracking] = useState<TrackResult | null>(null);
    const [trackingError, setTrackingError] = useState("");
    const [busy, setBusy] = useState(false);

    async function lookup(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setTracking(null);
        setTrackingError("");
        if (!/^[a-f0-9]{64}$/i.test(trackingToken.trim())) {
            setTrackingError("Không tìm thấy đơn với thông tin tra cứu này.");
            return;
        }
        setBusy(true);
        try {
            const { data, error: rpcError } =
                await createSupabaseBrowserClient().rpc(
                    "get_public_order_status",
                    {
                        p_tracking_token: trackingToken.trim(),
                    },
                );
            if (rpcError)
                throw new Error(
                    "Không thể tra cứu lúc này. Vui lòng thử lại sau.",
                );
            const result = data as TrackResult;
            if (result.error_code)
                throw new Error(
                    "Không tìm thấy đơn với thông tin tra cứu này.",
                );
            setTracking(result);
        } catch (cause) {
            setTrackingError(
                cause instanceof Error
                    ? cause.message
                    : "Không thể tra cứu lúc này. Vui lòng thử lại sau.",
            );
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="order-tracker">
            <form className="tracking-form" onSubmit={lookup}>
                <strong>Tra cứu đơn hàng</strong>
                <label>
                    Token tra cứu
                    <input
                        type="password"
                        value={trackingToken}
                        onChange={(event) => {
                            setTrackingToken(event.target.value);
                            setTrackingError("");
                        }}
                        minLength={64}
                        maxLength={64}
                        pattern="[a-fA-F0-9]{64}"
                        required
                        autoComplete="off"
                    />
                </label>
                <small>
                    Token được cấp sau khi đặt hàng. Không chia sẻ token này với
                    người khác.
                </small>
                <button
                    className="button button--outline button--full"
                    type="submit"
                    disabled={busy}
                >
                    {busy ? "Đang tra cứu…" : "Tra cứu trạng thái"}
                </button>
                {trackingError && (
                    <p className="inline-warning" role="alert">
                        {trackingError}
                    </p>
                )}
            </form>
            {tracking && (
                <section
                    className="tracking-result"
                    role="status"
                    aria-live="polite"
                >
                    <h3>Thông tin đơn hàng</h3>
                    <p>
                        {tracking.fulfillment === "dine_in"
                            ? "Dùng tại quán"
                            : "Mang đi"}{" "}
                        · {orderStatusLabel[tracking.status ?? ""] ?? "Đang cập nhật"} ·{" "}
                        {money(Number(tracking.total_vnd ?? 0))}
                    </p>
                    {tracking.created_at && (
                        <p>
                            Thời gian:{" "}
                            {new Intl.DateTimeFormat("vi-VN", {
                                dateStyle: "medium",
                                timeStyle: "short",
                                timeZone: "Asia/Ho_Chi_Minh",
                            }).format(new Date(tracking.created_at))}
                        </p>
                    )}
                    {tracking.items?.length ? (
                        <ul>
                            {tracking.items.map((item, index) => (
                                <li
                                    key={`${index}-${item.snapshot?.product_name ?? "item"}`}
                                >
                                    {item.snapshot?.product_name ??
                                        "Món trong đơn"}
                                    {item.snapshot?.variant_name
                                        ? ` · ${item.snapshot.variant_name}`
                                        : ""}{" "}
                                    · {item.snapshot?.preparation_label ?? "Mặc định"}{" "}
                                    {item.snapshot?.item_note ? ` · Ghi chú: ${item.snapshot.item_note} ` : ""}
                                    × {item.quantity ?? 1} ·{" "}
                                    {money(Number(item.line_total_vnd ?? 0))}
                                </li>
                            ))}
                        </ul>
                    ) : null}
                    <small>Trạng thái thanh toán sẽ được quán cập nhật sau khi kiểm tra.</small>
                </section>
            )}
        </div>
    );
}

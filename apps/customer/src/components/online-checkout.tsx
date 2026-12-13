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
    fulfillment,
    tableId,
    tableName,
    tables,
    tablesLoading,
    tablesError,
    onTableChange,
    tableBalance,
    balanceLoading,
    balanceError,
}: {
    lines: CartLine[];
    catalog: PublicCatalog | null;
    unavailable: boolean;
    receipt: OnlineOrderReceipt | null;
    onOrderCreated: (receipt: OnlineOrderReceipt) => void;
    bankTransfer: BankTransferDetails | null;
    fulfillment: "pickup" | "dine_in";
    tableId: string;
    tableName: string;
    tables: { id: string; name: string }[];
    tablesLoading: boolean;
    tablesError: string;
    onTableChange: (tableId: string) => void;
    tableBalance: number | null;
    balanceLoading: boolean;
    balanceError: string;

}) {
    const idempotency = useRef<{ signature: string; key: string } | null>(null);
    const paymentMethod: "cash" | "bank_transfer" = fulfillment === "pickup" && bankTransfer ? "bank_transfer" : "cash";
    const cartSubtotal = lines.reduce(
        (sum, line) => sum + line.unitPriceVnd * line.quantity,
        0,
    );
    const hasTableBalance = fulfillment === "dine_in" && Boolean(tableId);
    const combinedTableTotal = tableBalance === null
        ? balanceLoading ? "Đang tính…" : "Chưa tính được"
        : money(tableBalance + cartSubtotal);

    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!catalog || unavailable) return;
        const data = new FormData(event.currentTarget);
        const enteredGuestName = String(data.get("guest_name") ?? "").trim();
        const guestName =
            enteredGuestName ||
            (fulfillment === "dine_in" ? "Khách tại bàn" : "");
        const guestPhone = String(data.get("guest_phone") ?? "").trim();
        const guestEmail = String(data.get("guest_email") ?? "").trim();
        if (fulfillment === "pickup" && !guestName) {
            setError("Vui lòng nhập tên khách.");
            return;
        }
        if (fulfillment === "dine_in" && !tableId) {
            setError("Vui lòng chọn bàn.");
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
                guestName,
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
                </section>
            ) : !lines.length ? (
                <section className="checkout-form checkout-balance-only">
                    <strong>Số tiền cần thanh toán</strong>
                    {fulfillment === "dine_in" && tableId ? <p className="muted">Tổng các khoản chưa thanh toán tại bàn đã chọn: {balanceLoading ? "Đang tính…" : tableBalance === null ? "chưa tải được" : money(tableBalance)}{balanceError ? ` · ${balanceError}` : ""}</p> : <p className="muted">Giỏ hàng chưa có món. Thêm món trước để gửi đơn mang đi.</p>}
                </section>
            ) : (
                <form className="checkout-form" onSubmit={submit}>
                    <strong>
                        {fulfillment === "dine_in"
                            ? "Thông tin đơn tại bàn"
                            : "Thông tin đơn mang đi"}
                    </strong>
                    {fulfillment === "dine_in" && (
                        <fieldset className="checkout-choice-group checkout-form__table-choice">
                            <legend>Chọn bàn</legend>
                            {tablesLoading ? (
                                <small>Đang tải danh sách bàn…</small>
                            ) : tablesError ? (
                                <small role="alert">{tablesError}</small>
                            ) : tables.length === 0 ? (
                                <small>Quán chưa có bàn khả dụng.</small>
                            ) : (
                                <div className="checkout-table-list">
                                    {tables.map((table) => (
                                        <label
                                            className={`checkout-table-choice${tableId === table.id ? " is-selected" : ""}`}
                                            key={table.id}
                                        >
                                            <input
                                                type="radio"
                                                name="checkout_table_id"
                                                value={table.id}
                                                checked={tableId === table.id}
                                                onChange={() => onTableChange(table.id)}
                                            />
                                            <span><b>{table.name}</b></span>
                                            {tableId === table.id && <i aria-hidden="true">✓</i>}
                                        </label>
                                    ))}
                                </div>
                            )}
                            {tableName && <small className="checkout-form__selected-table">Đơn sẽ được gửi đến {tableName}.</small>}
                        </fieldset>
                    )}
                    <div className="checkout-amount-summary" aria-live="polite">
                        <div>
                            <span>Giỏ món hiện tại</span>
                            <strong>{money(cartSubtotal)}</strong>
                        </div>
                        {hasTableBalance ? (
                            <>
                                <div>
                                    <span>Đơn chưa thanh toán tại bàn</span>
                                    <strong>
                                        {balanceLoading
                                            ? "Đang cập nhật…"
                                            : tableBalance === null
                                                ? "Chưa tải được"
                                                : money(tableBalance)}
                                    </strong>
                                </div>
                                <div className="checkout-amount-summary__total">
                                    <span>Tổng dự kiến tại bàn</span>
                                    <strong>{combinedTableTotal}</strong>
                                </div>
                            </>
                        ) : (
                            <div className="checkout-amount-summary__total">
                                <span>Tạm tính đơn hàng</span>
                                <strong>{money(cartSubtotal)}</strong>
                            </div>
                        )}
                        <small>
                            {hasTableBalance
                                ? "Tổng dự kiến gồm đơn đã gửi chưa thanh toán tại bàn và giỏ món hiện tại. Quán xác nhận số tiền cuối cùng."
                                : "Tạm tính giỏ món hiện tại; quán xác nhận số tiền cuối cùng."}
                        </small>
                    </div>
                    <label>
                        Tên người nhận
                        {fulfillment === "pickup"
                            ? " (bắt buộc)"
                            : " (tùy chọn)"}
                        <input
                            name="guest_name"
                            maxLength={120}
                            autoComplete="name"
                            required={fulfillment === "pickup"}
                        />
                    </label>

                    <label>
                        Số điện thoại (tùy chọn)
                        <input name="guest_phone" type="tel" maxLength={32} autoComplete="tel" placeholder="Không bắt buộc" />
                    </label>

                    <label>
                        Email (tùy chọn)
                        <input
                            name="guest_email"
                            type="email"
                            maxLength={254}
                            autoComplete="email"
                            placeholder="Không bắt buộc"
                        />
                    </label>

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
                            ? "Bạn không cần nhập thông tin cá nhân. Đơn sẽ được gửi đến bàn đã chọn; quán sẽ xác nhận trước khi chuẩn bị."
                            : bankTransfer
                              ? "Chỉ cần tên người nhận. Chỉ chuyển khoản sau khi mã QR hiển thị; quán sẽ xác nhận khi kiểm tra tiền vào."
                              : "Chỉ cần tên người nhận. Bạn thanh toán khi nhận món."}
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

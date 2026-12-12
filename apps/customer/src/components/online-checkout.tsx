"use client";

import Image from "next/image";
import { useRef, useState, type FormEvent } from "react";
import { createSupabaseBrowserClient } from "@nha-hat-de/shared/supabase/client";
import type { CartLine } from "@/lib/cart";
import type { PublicCatalog } from "@/lib/catalog";
import {
    clearOrderIdempotencyKey,
    getOrCreateOrderIdempotencyKey,
    isValidOrderLookupInput,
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
        snapshot?: { product_name?: string; variant_name?: string };
        quantity?: number;
        line_total_vnd?: number | string;
    }[];
    error_code?: string;
};
const money = (value: number) =>
    new Intl.NumberFormat("vi-VN").format(value) + " ₫";

export default function OnlineCheckout({
    lines,
    catalog,
    unavailable,
    receipt,
    onOrderCreated,
    bankTransfer,
    tableQr,
}: {
    lines: CartLine[];
    catalog: PublicCatalog | null;
    unavailable: boolean;
    receipt: OnlineOrderReceipt | null;
    onOrderCreated: (receipt: OnlineOrderReceipt) => void;
    bankTransfer: BankTransferDetails | null;
    tableQr: { token: string; name: string } | null;

}) {
    const idempotency = useRef<{ signature: string; key: string } | null>(null);
    const [paymentMethod, setPaymentMethod] = useState<
        "cash" | "bank_transfer"
    >("cash");
    const [fulfillment, setFulfillment] = useState<"pickup" | "dine_in">(
        tableQr ? "dine_in" : "pickup",
    );

    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!catalog || unavailable) return;
        const data = new FormData(event.currentTarget);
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
                      }
                    : {
                          variant_id: line.variantId,
                          quantity: line.quantity,
                          option_ids: line.options.map((option) => option.id),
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
                tableQr?.token,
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
                    p_guest_name: String(data.get("guest_name") ?? ""),
                    p_guest_phone:
                        fulfillment === "pickup"
                            ? String(data.get("guest_phone") ?? "").trim()
                            : "",
                    p_guest_email:
                        String(data.get("guest_email") ?? "") || null,
                    p_payment_method: paymentMethod,
                    p_idempotency_key: idempotencyKey,
                    p_note: String(data.get("note") ?? "") || null,
                    p_bank_settings_version:
                        paymentMethod === "bank_transfer"
                            ? bankTransfer?.configVersion
                            : null,
                    p_table_qr_token:
                        fulfillment === "dine_in" ? tableQr?.token : null,
                },
            );
            // During the Production schema rollout, the older RPC accepts an
            // optional p_table_id instead of the new QR token argument. Keep
            // pickup orders working on that schema; dine-in still requires
            // the QR-secured migration and must fail closed.
            if (rpcError && fulfillment === "pickup" && rpcError.code === "PGRST202") {
                ({ data: result, error: rpcError } = await supabase.rpc(
                    "place_online_order",
                    {
                        p_items: items,
                        p_fulfillment: fulfillment,
                        p_guest_name: String(data.get("guest_name") ?? ""),
                        p_guest_phone: String(data.get("guest_phone") ?? "").trim(),
                        p_guest_email: String(data.get("guest_email") ?? "") || null,
                        p_payment_method: paymentMethod,
                        p_idempotency_key: idempotencyKey,
                        p_note: String(data.get("note") ?? "") || null,
                        p_bank_settings_version:
                            paymentMethod === "bank_transfer"
                                ? bankTransfer?.configVersion
                                : null,
                        p_table_id: null,
                    },
                ));
            }
            if (rpcError)
                throw new Error(
                    "Backend chưa nhận được đơn. Kiểm tra giờ nhận đơn, giá, lựa chọn, bàn và tồn kho rồi thử lại.",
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

    if (!lines.length && !receipt) return null;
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
                        . Tổng backend xác nhận:{" "}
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
            ) : (
                <form className="checkout-form" onSubmit={submit}>
                    <strong>Thông tin nhận món</strong>
                    <label>
                        Họ tên (tùy chọn)
                        <input
                            name="guest_name"
                            maxLength={120}
                            autoComplete="name"
                        />
                    </label>

                    {fulfillment === "pickup" ? (
                        <label>
                            Số điện thoại (tùy chọn)
                            <input
                                name="guest_phone"
                                type="tel"
                                maxLength={32}
                                autoComplete="tel"
                                placeholder="Có thể để trống"
                            />
                        </label>
                    ) : (
                        <div className="checkout-table-info">
                            <strong>Số bàn</strong>
                            <p>{tableQr?.name ?? "Chưa xác định bàn"}</p>
                        </div>
                    )}

                    <label>
                        Email (tùy chọn)
                        <input
                            name="guest_email"
                            type="email"
                            maxLength={254}
                            autoComplete="email"
                        />
                    </label>

                    <label>
                        Hình thức nhận món
                        <select
                            value={fulfillment}
                            onChange={(event) =>
                                setFulfillment(
                                    event.target.value as "pickup" | "dine_in",
                                )
                            }
                        >
                            <option value="pickup">Mang đi</option>
                            {tableQr && (
                                <option value="dine_in">
                                    Dùng tại quán · {tableQr.name}
                                </option>
                            )}
                        </select>
                    </label>

                    {tableQr && fulfillment === "dine_in" && (
                        <p className="muted">
                            Bàn được nhận diện từ QR đã xác thực:{" "}
                            <b>{tableQr.name}</b>.
                        </p>
                    )}
                    {!tableQr && (
                        <small>
                            Dùng tại quán chỉ khả dụng khi quét QR bàn hợp lệ.
                        </small>
                    )}
                    <label>
                        Thanh toán
                        <select
                            value={paymentMethod}
                            onChange={(event) =>
                                setPaymentMethod(
                                    event.target.value as
                                        | "cash"
                                        | "bank_transfer",
                                )
                            }
                        >
                            <option value="cash">Tiền mặt khi nhận món</option>
                            {bankTransfer && (
                                <option value="bank_transfer">
                                    Chuyển khoản ngân hàng · chờ quán xác nhận
                                </option>
                            )}
                        </select>
                    </label>
                    {paymentMethod === "bank_transfer" && bankTransfer && (
                        <div className="transfer-payment">
                            <Image
                                src={bankTransfer.qrUrl}
                                alt="Mã QR chuyển khoản của NHÀ HẠT DẺ"
                                width={180}
                                height={180}
                                unoptimized
                            />
                            <p>
                                {bankTransfer.bankName} ·{" "}
                                {bankTransfer.accountNumber}
                            </p>
                            <p>
                                Chủ tài khoản:{" "}
                                <b>{bankTransfer.accountHolder}</b>
                            </p>
                            <small>
                                QR đã được cửa hàng xác minh. Đơn hàng vẫn chờ
                                đối soát sau khi đặt.
                            </small>
                        </div>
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
                        {busy ? "Đang gửi…" : "Gửi đơn đến quán"}
                    </button>
                    <small>
                        Tên, số điện thoại và email đều tùy chọn. Backend xác
                        minh giá, lựa chọn, QR bàn và tồn kho. Chuyển khoản chỉ
                        được xác nhận sau khi quán đối soát tiền vào.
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
    const [trackingNumber, setTrackingNumber] = useState(() =>
        receipt ? String(receipt.order_number) : "",
    );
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
        if (
            !isValidOrderLookupInput(
                trackingNumber.trim(),
                trackingToken.trim(),
            )
        ) {
            setTrackingError("Không tìm thấy đơn với thông tin tra cứu này.");
            return;
        }
        setBusy(true);
        try {
            const { data, error: rpcError } =
                await createSupabaseBrowserClient().rpc(
                    "get_public_order_status",
                    {
                        p_order_number: trackingNumber.trim(),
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
                    Mã đơn
                    <input
                        inputMode="numeric"
                        pattern="[0-9]{1,19}"
                        value={trackingNumber}
                        onChange={(event) => {
                            setTrackingNumber(event.target.value);
                            setTrackingError("");
                        }}
                        required
                        autoComplete="off"
                    />
                </label>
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
                    <h3>Đơn #{trackingNumber}</h3>
                    <p>
                        {tracking.fulfillment === "dine_in"
                            ? "Dùng tại quán"
                            : "Mang đi"}{" "}
                        · {tracking.status} ·{" "}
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
                                    × {item.quantity ?? 1} ·{" "}
                                    {money(Number(item.line_total_vnd ?? 0))}
                                </li>
                            ))}
                        </ul>
                    ) : null}
                    <small>
                        Trạng thái thanh toán được quán xác nhận thủ công; API
                        tra cứu hiện không cung cấp trường trạng thái thanh
                        toán.
                    </small>
                </section>
            )}
        </div>
    );
}

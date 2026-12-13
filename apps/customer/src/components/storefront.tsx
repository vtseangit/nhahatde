"use client";

import Image from "next/image";
import {
    useEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";
import { type CatalogProduct, type PublicCatalog } from "@/lib/catalog";
import { getPreparationConfig } from "@/lib/product-preferences";
import {
    getPublicProductImageUrl,
    parseProductImageReference,
    isSupabaseStorageUrl,
} from "@/lib/product-image";
import { useModalAccessibility } from "@/lib/use-modal-accessibility";
import { createSupabaseBrowserClient } from "@nha-hat-de/shared/supabase/client";
import OnlineCheckout, {
    OrderTracker,
    type OnlineOrderReceipt,
} from "@/components/online-checkout";
import {
    getCatalogSnapshot,
    getServerCatalogSnapshot,
    retryCatalog,
    subscribeCatalog,
} from "@/lib/catalog-store";
import {
    currentUnitPrice,
    canConfigureProduct,
    formatVnd,
    makeCartKey,
    MAX_CART_QUANTITY,
    reconcileCartLine,
    getCartSnapshot,
    getServerCartSnapshot,
    subscribeCart,
    updateCart,
    validateOptionSelection,
    type CartLine,
    type CartOption,
} from "@/lib/cart";

type SelectedOptions = Record<string, string[]>;

function productSymbol(product: CatalogProduct, categoryName: string): string {
    if (product.isCombo) return "🎁";
    const text = `${product.name} ${categoryName}`.toLocaleLowerCase("vi");
    if (text.includes("mì") || text.includes("mi cay")) return "🍜";
    if (text.includes("trà") || text.includes("sữa")) return "🧋";
    if (text.includes("cá") || text.includes("viên")) return "🍢";
    return "🍟";
}

function ProductArtwork({
    product,
    categoryName,
}: {
    product: CatalogProduct;
    categoryName: string;
}) {
    const reference = useMemo(
        () => parseProductImageReference(product.imagePath),
        [product.imagePath],
    );
    return (
        <ProductArtworkContent
            key={`${product.id}:${product.imagePath ?? ""}`}
            product={product}
            categoryName={categoryName}
            reference={reference}
        />
    );
}

function ProductArtworkContent({
    product,
    categoryName,
    reference,
}: {
    product: CatalogProduct;
    categoryName: string;
    reference: ReturnType<typeof parseProductImageReference>;
}) {
    const [signedSource, setSignedSource] = useState<string | null>(null);
    const [imageFailed, setImageFailed] = useState(false);
    const signingAttempted = useRef(false);
    const publicStorageUrl =
        reference?.kind === "storage"
            ? getPublicProductImageUrl(
                  reference,
                  process.env.NEXT_PUBLIC_SUPABASE_URL,
              )
            : null;
    const source =
        signedSource ??
        (reference?.kind === "url" ? reference.src : publicStorageUrl);

    async function handleImageError() {
        if (reference?.kind === "storage" && !signingAttempted.current) {
            signingAttempted.current = true;
            try {
                const { data, error } = await createSupabaseBrowserClient()
                    .storage.from(reference.bucket)
                    .createSignedUrl(reference.objectPath, 60 * 60);
                if (!error && data?.signedUrl) {
                    setSignedSource(data.signedUrl);
                    return;
                }
            } catch {
                // Fall back to the illustrated placeholder when private media is not readable.
            }
        }
        setImageFailed(true);
    }

    const showImage = Boolean(source && !imageFailed);
    return (
        <div
            className={`product-art${showImage ? " product-art--photo" : ""}`}
            role={showImage ? "img" : "presentation"}
            aria-label={showImage ? product.name : undefined}
        >
            {showImage && source && (
                <Image
                    className="product-art__image"
                    src={source}
                    alt={product.name}
                    fill
                    sizes="(max-width: 640px) 50vw, (max-width: 900px) 50vw, 33vw"
                    loading="lazy"
                    unoptimized={
                        !isSupabaseStorageUrl(
                            source,
                            process.env.NEXT_PUBLIC_SUPABASE_URL,
                        )
                    }
                    onError={() => void handleImageError()}
                />
            )}
            {!showImage && (
                <span aria-hidden="true">
                    {productSymbol(product, categoryName)}
                </span>
            )}
        </div>
    );
}

function ProductCard({
    product,
    categoryName,
    onSelect,
}: {
    product: CatalogProduct;
    categoryName: string;
    onSelect: (product: CatalogProduct) => void;
}) {
    const prices = product.isCombo
        ? product.comboPriceVnd === null
            ? []
            : [product.comboPriceVnd]
        : product.variants
              .filter((variant) => variant.isAvailable)
              .map((variant) => variant.priceVnd);
    const canConfigure = canConfigureProduct(product);
    const storeDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
    const soldOutToday = !canConfigure && product.variants.some((variant) => variant.soldOutOn === storeDate);
    const priceLabel = prices.length
        ? prices.length > 1
            ? `Từ ${formatVnd(Math.min(...prices))}`
            : formatVnd(prices[0])
        : product.variants.length && product.variants.every((variant) => !variant.isAvailable)
            ? product.variants.some((variant) => variant.soldOutOn)
                ? "Hết hàng hôm nay"
                : "Hết hàng"
            : "Giá đang được cập nhật";

    return (
        <article className="product-card">
            <ProductArtwork product={product} categoryName={categoryName} />
            <div className="product-card__body">
                <div className="product-card__eyebrow">
                    {categoryName || "Thực đơn"}
                </div>
                <h3>{product.name}</h3>
                {!canConfigure && product.variants.length > 0 && <p className="product-stock-note">{soldOutToday ? "Hết hàng hôm nay · Hẹn bạn ngày mai!" : "Tạm hết hàng"}</p>}
                {product.description && (
                    <p className="product-card__description">
                        {product.description}
                    </p>
                )}
                <div className="product-card__bottom">
                    <strong>{priceLabel}</strong>
                    <button
                        className="button button--small button--outline"
                        type="button"
                        disabled={!canConfigure}
                        onClick={() => onSelect(product)}
                    >
                        {canConfigure ? "Chọn món" : product.variants.length && product.variants.every((variant) => !variant.isAvailable) ? "Hết hàng" : "Đang cập nhật"}
                    </button>
                </div>
            </div>
        </article>
    );
}

function ProductDialog({
    product,
    categoryName,
    onClose,
    onAdd,
}: {
    product: CatalogProduct;
    categoryName: string;
    onClose: () => void;
    onAdd: (line: CartLine) => void;
}) {
    const [variantId, setVariantId] = useState(product.variants.find((variant) => variant.isAvailable)?.id ?? product.variants[0]?.id ?? "");
    const [selections, setSelections] = useState<SelectedOptions>(() =>
        Object.fromEntries(
            product.optionGroups.map((group) => [
                group.id,
                group.minSelections > 0
                    ? group.options
                          .slice(0, group.minSelections)
                          .map((option) => option.id)
                    : [],
            ]),
        ),
    );
    const [quantity, setQuantity] = useState(1);
    const preparation = getPreparationConfig(categoryName, product.name);
    const [preparationChoice, setPreparationChoice] = useState(preparation.defaultChoice);
    const [itemNote, setItemNote] = useState("");
    const [validationMessage, setValidationMessage] = useState("");

    const chosenOptions = product.optionGroups.flatMap((group) =>
        group.options.filter((option) =>
            (selections[group.id] ?? []).includes(option.id),
        ),
    );
    const selectedOptionIds = chosenOptions.map((option) => option.id);
    const unitPrice = currentUnitPrice(product, variantId, selectedOptionIds);
    const optionSelection = validateOptionSelection(product, selectedOptionIds);
    const hasUnconfiguredComboChoices =
        product.isCombo && product.comboHasSelectableItems;
    const selectable = canConfigureProduct(product);

    function toggleOption(
        groupId: string,
        optionId: string,
        maxSelections: number,
    ) {
        setSelections((current) => {
            const existing = current[groupId] ?? [];
            if (existing.includes(optionId)) {
                return {
                    ...current,
                    [groupId]: existing.filter((id) => id !== optionId),
                };
            }
            if (maxSelections === 1)
                return { ...current, [groupId]: [optionId] };
            if (existing.length >= maxSelections) return current;
            return { ...current, [groupId]: [...existing, optionId] };
        });
        setValidationMessage("");
    }

    function addToCart() {
        if (!optionSelection.valid) {
            const missingGroup = product.optionGroups.find(
                (group) =>
                    (selections[group.id] ?? []).length < group.minSelections,
            );
            setValidationMessage(
                missingGroup
                    ? `Vui lòng chọn đủ mục “${missingGroup.name}”.`
                    : "Lựa chọn món không còn hợp lệ. Vui lòng kiểm tra lại.",
            );
            return;
        }
        if (hasUnconfiguredComboChoices) {
            setValidationMessage(
                "Lựa chọn thành phần của combo chưa được cấu hình đầy đủ.",
            );
            return;
        }
        if (unitPrice === null) {
            setValidationMessage(
                "Món này chưa có giá hoặc phiên bản đang bán.",
            );
            return;
        }

        const variant = product.variants.find((item) => item.id === variantId);
        const chosen: CartOption[] = chosenOptions.map((option) => ({
            id: option.id,
            name: option.name,
            priceDeltaVnd: option.priceDeltaVnd,
        }));
        const cartVariantId = product.isCombo ? product.id : variantId;
        const cartVariantName = product.isCombo
            ? "Combo"
            : (variant?.name ?? "");
        const line: CartLine = {
            key: makeCartKey(cartVariantId, chosen, preparationChoice, itemNote.trim()),
            productId: product.id,
            productName: product.name,
            variantId: cartVariantId,
            variantName: cartVariantName,
            options: chosen,
            quantity,
            unitPriceVnd: unitPrice,
            preparationKind: preparation.kind,
            preparationLabel: preparationChoice,
            itemNote: itemNote.trim(),
        };
        onAdd(line);
        onClose();
    }

    const dialogRef = useModalAccessibility<HTMLElement>(onClose);

    return (
        <div
            className="dialog-backdrop"
            role="presentation"
            onMouseDown={onClose}
        >
            <section
                className="product-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="product-dialog-title"
                ref={dialogRef}
                tabIndex={-1}
                onMouseDown={(event) => event.stopPropagation()}
            >
                <button
                    className="icon-button dialog-close"
                    type="button"
                    aria-label="Đóng chi tiết món"
                    onClick={onClose}
                >
                    ×
                </button>
                <ProductArtwork product={product} categoryName={categoryName} />
                <div className="product-dialog__content">
                    <p className="eyebrow">{categoryName || "Thực đơn"}</p>
                    <h2 id="product-dialog-title">{product.name}</h2>
                    {product.description && (
                        <p className="muted">{product.description}</p>
                    )}
                    {product.isCombo && product.comboComponents.length > 0 && (
                        <p className="muted">
                            Thành phần:{" "}
                            {product.comboComponents
                                .map(
                                    (item) =>
                                        item.productName +
                                        " · " +
                                        item.variantName +
                                        " × " +
                                        item.quantity,
                                )
                                .join(", ")}
                        </p>
                    )}

                    {!product.isCombo && product.variants.length > 1 && (
                        <fieldset className="choice-group">
                            <legend>Chọn phiên bản</legend>
                            {product.variants
                                .filter((variant) => variant.isAvailable)
                                .map((variant) => (
                                    <label
                                        className="choice-row"
                                        key={variant.id}
                                    >
                                        <span>
                                            <input
                                                type="radio"
                                                name="variant"
                                                checked={
                                                    variantId === variant.id
                                                }
                                                onChange={() =>
                                                    setVariantId(variant.id)
                                                }
                                            />{" "}
                                            {variant.name}
                                        </span>
                                        <strong>
                                            {formatVnd(variant.priceVnd)}
                                        </strong>
                                    </label>
                                ))}
                        </fieldset>
                    )}

                    {product.optionGroups.map((group) => (
                        <fieldset className="choice-group" key={group.id}>
                            <legend>
                                {group.name}{" "}
                                <span>
                                    {group.minSelections > 0
                                        ? "Bắt buộc"
                                        : "Tùy chọn"}
                                </span>
                            </legend>
                            {group.options.length ? (
                                group.options.map((option) => {
                                    const checked = (
                                        selections[group.id] ?? []
                                    ).includes(option.id);
                                    const inputType =
                                        group.maxSelections === 1
                                            ? "radio"
                                            : "checkbox";
                                    return (
                                        <label
                                            className="choice-row"
                                            key={option.id}
                                        >
                                            <span>
                                                <input
                                                    type={inputType}
                                                    name={`option-${group.id}`}
                                                    checked={checked}
                                                    onChange={() =>
                                                        toggleOption(
                                                            group.id,
                                                            option.id,
                                                            group.maxSelections,
                                                        )
                                                    }
                                                />
                                                {option.name}
                                            </span>
                                            <strong>
                                                {option.priceDeltaVnd > 0
                                                    ? `+${formatVnd(option.priceDeltaVnd)}`
                                                    : "Miễn phí"}
                                            </strong>
                                        </label>
                                    );
                                })
                            ) : (
                                <p className="muted choice-empty">
                                    Chưa có lựa chọn đang bán.
                                </p>
                            )}
                        </fieldset>
                    ))}

                    {preparation.kind !== "default" && <fieldset className="preparation-choice-group"><legend>{preparation.label}</legend><div className="preparation-choice-list">{preparation.choices.map((choice) => <label className="preparation-chip" key={choice}><input type="radio" name="preparation-choice" checked={preparationChoice === choice} onChange={() => setPreparationChoice(choice)}/>{choice}</label>)}</div></fieldset>}
                    <div className="product-note-field">
                        <label htmlFor="product-item-note">Ghi chú</label>
                        <textarea
                            id="product-item-note"
                            maxLength={250}
                            rows={3}
                            value={itemNote}
                            onChange={(event) => setItemNote(event.target.value)}
                            placeholder="Nhập ghi chú cho món này (không bắt buộc)"
                        />
                    </div>

                    {hasUnconfiguredComboChoices && (
                        <p className="inline-warning">
                            Combo có lựa chọn thành phần nhưng cấu hình hiện tại
                            chưa đủ để đặt chính xác.
                        </p>
                    )}
                    <div className="dialog-actions">
                        <div className="quantity-control" aria-label="Số lượng">
                            <button
                                type="button"
                                aria-label="Giảm số lượng"
                                onClick={() =>
                                    setQuantity((value) =>
                                        Math.max(1, value - 1),
                                    )
                                }
                            >
                                −
                            </button>
                            <span>{quantity}</span>
                            <button
                                type="button"
                                aria-label="Tăng số lượng"
                                disabled={quantity >= MAX_CART_QUANTITY}
                                onClick={() =>
                                    setQuantity((value) =>
                                        Math.min(MAX_CART_QUANTITY, value + 1),
                                    )
                                }
                            >
                                +
                            </button>
                        </div>
                        <button
                            className="button button--primary"
                            type="button"
                            disabled={
                                !selectable || hasUnconfiguredComboChoices
                            }
                            onClick={addToCart}
                        >
                            Thêm ·{" "}
                            {unitPrice === null
                                ? "Chưa có giá"
                                : formatVnd(unitPrice * quantity)}
                        </button>
                    </div>
                    {validationMessage && (
                        <p className="inline-warning" role="alert">
                            {validationMessage}
                        </p>
                    )}
                    <p className="price-note">
                        Giá cuối cùng sẽ được quán xác nhận khi tiếp nhận đơn.
                    </p>
                </div>
            </section>
        </div>
    );
}

export type BankTransferDetails = {
    bankName: string;
    bankBin: string;
    accountNumber: string;
    accountHolder: string;
    qrUrl: string;
    configVersion: string;
};
function CartDrawer({
    lines,
    catalog,
    onClose,
    onChangeQuantity,
    onChangeNote,
    onRemove,
    onCheckout,
}: {
    lines: CartLine[];
    catalog: PublicCatalog | null;
    onClose: () => void;
    onChangeQuantity: (key: string, quantity: number) => void;
    onChangeNote: (key: string, note: string) => void;
    onRemove: (key: string) => void;
    onCheckout: () => void;
}) {
    const details = lines.map((line) => {
        const product = catalog?.products.find(
            (item) => item.id === line.productId,
        );
        return { line, reconciliation: reconcileCartLine(line, product) };
    });
    const unavailable = details.some(
        (item) => item.reconciliation.status === "unavailable",
    );
    const total = unavailable
        ? null
        : details.reduce(
              (sum, item) =>
                  sum +
                  (item.reconciliation.status === "unavailable"
                      ? 0
                      : item.reconciliation.currentPriceVnd) *
                      item.line.quantity,
              0,
          );

    function acceptCurrentDetails(key: string) {
        const detail = details.find((item) => item.line.key === key);
        if (!detail || detail.reconciliation.status !== "changed") return;
        const currentLine = detail.reconciliation.line;
        updateCart((current) =>
            current.map((item) => (item.key === key ? currentLine : item)),
        );
    }

    const dialogRef = useModalAccessibility<HTMLElement>(onClose);

    return (
        <div
            className="drawer-backdrop"
            role="presentation"
            onMouseDown={onClose}
        >
            <aside
                ref={dialogRef}
                tabIndex={-1}
                className="cart-drawer"
                role="dialog"
                aria-modal="true"
                aria-labelledby="cart-title"
                onMouseDown={(event) => event.stopPropagation()}
            >
                <div className="cart-drawer__header">
                    <div>
                        <p className="eyebrow">Giỏ món của bạn</p>
                        <h2 id="cart-title">
                            Giỏ hàng{" "}
                            <span>
                                (
                                {lines.reduce(
                                    (sum, line) => sum + line.quantity,
                                    0,
                                )}
                                )
                            </span>
                        </h2>
                    </div>
                    <button
                        className="icon-button"
                        type="button"
                        aria-label="Đóng giỏ hàng"
                        onClick={onClose}
                    >
                        ×
                    </button>
                </div>
                {!lines.length ? (
                    <div className="cart-empty">
                        <span aria-hidden="true">🧺</span>
                        <h3>Giỏ hàng đang trống</h3>
                        <p>Chọn món từ thực đơn để bắt đầu.</p>
                    </div>
                ) : (
                    <>
                        <div className="cart-lines">
                            {details.map(({ line, reconciliation }) => (
                                <article className="cart-line" key={line.key}>
                                    <div className="cart-line__main">
                                        <div>
                                            <h3>{line.productName}</h3>
                                            <p>{line.variantName}</p>
                                            <small>{line.preparationLabel ?? "Mặc định"}</small>
                                            {line.options.length > 0 && (
                                                <small>
                                                    {line.options
                                                        .map(
                                                            (option) =>
                                                                option.name,
                                                        )
                                                        .join(" · ")}
                                                </small>
                                            )}
                                        </div>
                                        <button
                                            className="text-button"
                                            type="button"
                                            onClick={() => onRemove(line.key)}
                                        >
                                            Xóa
                                        </button>
                                    </div>
                                    <label className="cart-line__note">
                                        <span>Ghi chú</span>
                                        <textarea
                                            maxLength={250}
                                            rows={2}
                                            defaultValue={line.itemNote ?? ""}
                                            onBlur={(event) => onChangeNote(line.key, event.currentTarget.value)}
                                            placeholder="Nhập ghi chú cho món này (không bắt buộc)"
                                        />
                                    </label>
                                    <div className="cart-line__bottom">
                                        <div className="quantity-control quantity-control--compact">
                                            <button
                                                type="button"
                                                aria-label={`Giảm ${line.productName}`}
                                                onClick={() =>
                                                    onChangeQuantity(
                                                        line.key,
                                                        line.quantity - 1,
                                                    )
                                                }
                                            >
                                                −
                                            </button>
                                            <span>{line.quantity}</span>
                                            <button
                                                type="button"
                                                aria-label={`Tăng ${line.productName}`}
                                                disabled={
                                                    line.quantity >=
                                                    MAX_CART_QUANTITY
                                                }
                                                onClick={() =>
                                                    onChangeQuantity(
                                                        line.key,
                                                        line.quantity + 1,
                                                    )
                                                }
                                            >
                                                +
                                            </button>
                                        </div>
                                        <strong>
                                            {reconciliation.status ===
                                            "unavailable"
                                                ? "Món không còn bán"
                                                : formatVnd(
                                                      reconciliation.currentPriceVnd *
                                                          line.quantity,
                                                  )}
                                        </strong>
                                    </div>
                                    {reconciliation.status ===
                                        "unavailable" && (
                                        <p className="inline-warning">
                                            Món hoặc lựa chọn này không còn
                                            trong menu hiện tại. Hãy xóa món
                                            trước khi đặt.
                                        </p>
                                    )}
                                    {reconciliation.status === "changed" && (
                                        <div
                                            className="inline-warning"
                                            role="status"
                                        >
                                            <p>
                                                {reconciliation.line
                                                    .unitPriceVnd !==
                                                line.unitPriceVnd
                                                    ? `Giá đã đổi từ ${formatVnd(line.unitPriceVnd)} thành ${formatVnd(reconciliation.currentPriceVnd)}.`
                                                    : "Tên món, phiên bản hoặc lựa chọn đã được cửa hàng cập nhật."}{" "}
                                                Kiểm tra rồi xác nhận để tiếp
                                                tục.
                                            </p>
                                            <button
                                                className="button button--outline button--small"
                                                type="button"
                                                onClick={() =>
                                                    acceptCurrentDetails(
                                                        line.key,
                                                    )
                                                }
                                            >
                                                Xác nhận thông tin mới
                                            </button>
                                        </div>
                                    )}
                                </article>
                            ))}
                        </div>
                        <div className="cart-summary">
                            <div className="cart-total">
                                <span>Tạm tính</span>
                                <strong>
                                    {total === null
                                        ? "Cần cập nhật món"
                                        : formatVnd(total)}
                                </strong>
                            </div>
                            <p>
                                Chưa bao gồm phí phát sinh (nếu có). Quán sẽ xác
                                nhận tổng tiền trước khi chuẩn bị món.
                            </p>
                        </div>
                    </>
                )}
                {lines.length > 0 && <div className="cart-drawer__continue"><button className="button button--outline" type="button" onClick={onClose}>Tiếp tục chọn món</button><button className="button button--primary" type="button" onClick={onCheckout}>Chọn chỗ thanh toán</button></div>}
            </aside>
        </div>
    );
}

export default function Storefront({
    bankTransfer,
}: {
    bankTransfer: BankTransferDetails | null;
}) {
    const catalogState = useSyncExternalStore(
        subscribeCatalog,
        getCatalogSnapshot,
        getServerCatalogSnapshot,
    );
    const catalog = catalogState.status === "ready" ? catalogState.data : null;
    const loading =
        catalogState.status === "idle" || catalogState.status === "loading";
    const loadError =
        catalogState.status === "error" ? catalogState.message : "";
    const [search, setSearch] = useState("");
    const [categoryId, setCategoryId] = useState("all");
    const [selectedProduct, setSelectedProduct] =
        useState<CatalogProduct | null>(null);
    const cart = useSyncExternalStore(
        subscribeCart,
        getCartSnapshot,
        getServerCartSnapshot,
    );
    const [cartOpen, setCartOpen] = useState(false);
    const [checkoutOpen, setCheckoutOpen] = useState(false);
    const [tableUnpaidBalance, setTableUnpaidBalance] = useState<number | null>(null);
    const [fulfillment, setFulfillment] = useState<"pickup" | "dine_in">("pickup");
    const [tables, setTables] = useState<{ id: string; name: string }[]>([]);
    const [tablesLoading, setTablesLoading] = useState(true);
    const [tablesError, setTablesError] = useState("");
    const [selectedTableId, setSelectedTableId] = useState("");
    const [locationSelectorOpen, setLocationSelectorOpen] = useState(false);
    const locationSelectorRef = useRef<HTMLDivElement | null>(null);
    const [balanceLoading, setBalanceLoading] = useState(false);
    const [balanceError, setBalanceError] = useState("");
    const [balanceRefresh, setBalanceRefresh] = useState(0);
    const [orderReceipt, setOrderReceipt] = useState<OnlineOrderReceipt | null>(
        null,
    );
    const [notice, setNotice] = useState("");

    const [tableQr, setTableQr] = useState<{
        token: string;
        id: string;
        name: string;
    } | null>(null);

    const [tableQrError, setTableQrError] = useState("");

    useEffect(() => {
        let active = true;
        void createSupabaseBrowserClient()
            .from("storefront_tables")
            .select("id,name")
            .order("name")
            .then(({ data, error }) => {
                if (!active) return;
                if (error) {
                    setTablesError("Chưa tải được danh sách bàn.");
                    setTables([]);
                } else {
                    setTables((data ?? []) as { id: string; name: string }[]);
                    setTablesError("");
                }
                setTablesLoading(false);
            }, () => {
                if (!active) return;
                setTablesError("Chưa tải được danh sách bàn.");
                setTables([]);
                setTablesLoading(false);
            });
        return () => { active = false; };
    }, []);

    useEffect(() => {
        if (!tableQr) return;
        setFulfillment("dine_in");
        setSelectedTableId(tableQr.id);
    }, [tableQr]);

    useEffect(() => {
        if (fulfillment !== "dine_in" || selectedTableId || !tables.length) return;
        setSelectedTableId(tableQr?.id && tables.some(table => table.id === tableQr.id)
            ? tableQr.id
            : tables[0].id);
    }, [fulfillment, selectedTableId, tableQr, tables]);

    useEffect(() => {
        if (fulfillment !== "dine_in" || !selectedTableId) {
            setTableUnpaidBalance(null);
            setBalanceLoading(false);
            setBalanceError("");
            return;
        }
        let active = true;
        setTableUnpaidBalance(null);
        setBalanceLoading(true);
        setBalanceError("");
        void createSupabaseBrowserClient()
            .rpc("get_storefront_table_balance", { p_table_id: selectedTableId })
            .then(({ data, error }) => {
                if (!active) return;
                const result = data as { total_unpaid_vnd?: number | string } | null;
                if (error || result?.total_unpaid_vnd === undefined) {
                    setTableUnpaidBalance(null);
                    setBalanceError("Chưa tải được số tiền còn lại của bàn.");
                } else {
                    setTableUnpaidBalance(Number(result.total_unpaid_vnd));
                    setBalanceError("");
                }
                setBalanceLoading(false);
            }, () => {
                if (!active) return;
                setTableUnpaidBalance(null);
                setBalanceError("Chưa tải được số tiền còn lại của bàn.");
                setBalanceLoading(false);
            });
        return () => { active = false; };
    }, [balanceRefresh, fulfillment, selectedTableId]);

    useEffect(() => {
        if (!locationSelectorOpen) return;
        const closeWhenOutside = (event: PointerEvent) => {
            if (!locationSelectorRef.current?.contains(event.target as Node))
                setLocationSelectorOpen(false);
        };
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === "Escape") setLocationSelectorOpen(false);
        };
        document.addEventListener("pointerdown", closeWhenOutside);
        document.addEventListener("keydown", closeOnEscape);
        return () => {
            document.removeEventListener("pointerdown", closeWhenOutside);
            document.removeEventListener("keydown", closeOnEscape);
        };
    }, [locationSelectorOpen]);

    // Xác minh mã QR bàn
    useEffect(() => {
        const params = new URLSearchParams(
            window.location.hash.replace(/^#/, ""),
        );

        const rawToken = params.get("table");

        if (rawToken === null) return;

        const discardQrFragment = () =>
            window.history.replaceState(
                null,
                "",
                window.location.pathname + window.location.search,
            );

        if (!/^[a-f0-9]{64}$/i.test(rawToken)) {
            void Promise.resolve().then(() =>
                setTableQrError(
                    "Mã QR bàn không hợp lệ. Quét lại mã đang được quán sử dụng.",
                ),
            );

            discardQrFragment();
            return;
        }

        const token = rawToken.toLowerCase();

        void createSupabaseBrowserClient()
            .rpc("resolve_table_qr", {
                p_table_qr_token: token,
            })
            .then(
                ({ data, error }) => {
                    const result = data as {
                        valid?: boolean;
                        table_id?: string;
                        table_name?: string;
                    } | null;

                    if (
                        !error &&
                        result?.valid &&
                        result.table_id &&
                        result.table_name
                    ) {
                        setTableQr({
                            token,
                            id: result.table_id,
                            name: result.table_name,
                        });

                        setTableQrError("");
                    } else {
                        setTableQr(null);

                        setTableQrError(
                            "QR bàn không hợp lệ, đã bị thu hồi hoặc bàn đang tắt.",
                        );
                    }

                    discardQrFragment();
                },
                () => {
                    setTableQr(null);

                    setTableQrError(
                        "Không thể xác minh QR bàn. Kiểm tra kết nối rồi quét lại.",
                    );

                    discardQrFragment();
                },
            );
    }, []);


    const filteredProducts = useMemo(() => {
        if (!catalog) return [];
        const normalizedSearch = search
            .trim()
            .toLocaleLowerCase("vi");
        return catalog.products.filter((product) => {
            const categoryName =
                catalog.categories.find(
                    (item) => item.id === product.categoryId,
                )?.name ?? "";
            const normalizedText =
                `${product.name} ${product.description ?? ""} ${categoryName}`
                    .toLocaleLowerCase("vi");
            return (
                (categoryId === "all" || product.categoryId === categoryId) &&
                normalizedText.includes(normalizedSearch)
            );
        }).sort((left, right) => Number(canConfigureProduct(right)) - Number(canConfigureProduct(left)));
    }, [catalog, categoryId, search]);

    const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);
    const cartTotalVnd = cart.reduce((sum, line) => sum + line.unitPriceVnd * line.quantity, 0);
    const hasSelectedDineInTable = fulfillment === "dine_in" && Boolean(selectedTableId);
    const checkoutAmountLabel = hasSelectedDineInTable
        ? tableUnpaidBalance !== null
            ? formatVnd(tableUnpaidBalance + cartTotalVnd)
            : cartCount
                ? `${formatVnd(cartTotalVnd)} + bàn`
                : balanceLoading
                    ? "Đang tính…"
                    : ""
        : cartCount
            ? formatVnd(cartTotalVnd)
            : "";
    const checkoutUnavailable = !catalog || cart.some(line => {
        const product = catalog.products.find(item => item.id === line.productId);
        const status = reconcileCartLine(line, product).status;
        return status === "unavailable" || status === "changed";
    });

    function addLine(line: CartLine) {
        updateCart((current) => {
            const existing = current.find((item) => item.key === line.key);
            if (!existing) return [...current, line];
            return current.map((item) =>
                item.key === line.key
                    ? {
                          ...item,
                          quantity: Math.min(
                              MAX_CART_QUANTITY,
                              item.quantity + line.quantity,
                          ),
                      }
                    : item,
            );
        });
        setNotice(`${line.productName} đã được thêm vào giỏ.`);
        window.setTimeout(() => setNotice(""), 2600);
    }

    function changeQuantity(key: string, quantity: number) {
        if (quantity < 1) {
            updateCart((current) => current.filter((line) => line.key !== key));
            return;
        }
        updateCart((current) =>
            current.map((line) =>
                line.key === key
                    ? {
                          ...line,
                          quantity: Math.min(MAX_CART_QUANTITY, quantity),
                      }
                    : line,
            ),
        );
    }

    function changeLineNote(key: string, note: string) {
        updateCart((current) => current.map((line) => {
            if (line.key !== key) return line;
            const itemNote = note.slice(0, 250);
            return { ...line, itemNote, key: makeCartKey(line.variantId, line.options, line.preparationLabel, itemNote) };
        }));
    }

    const storeName = catalog?.storeName ?? "NHÀ HẠT DẺ";
    const selectedTable = tables.find(table => table.id === selectedTableId);
    const orderLocationSelector = (
        <div className="order-location" ref={locationSelectorRef}>
            <button
                className="order-location-trigger"
                type="button"
                aria-expanded={locationSelectorOpen}
                aria-controls="order-location-options"
                onClick={() => setLocationSelectorOpen(open => !open)}
            >
                <span className="order-location-trigger__pin" aria-hidden="true">⌖</span>
                <span className="order-location-trigger__text">
                    <small>Đang đặt tại</small>
                    <strong>{fulfillment === "dine_in" ? selectedTable?.name ?? tableQr?.name ?? (tablesLoading ? "Đang tải bàn…" : "Chọn bàn") : "Mang đi"}</strong>
                </span>
                <span className="order-location-trigger__chevron" aria-hidden="true">⌄</span>
            </button>
            {locationSelectorOpen && (
                <div className="order-location-popover" id="order-location-options" role="group" aria-label="Chọn bàn hoặc mang đi">
                    <fieldset className="checkout-choice-group">
                        <legend>Hình thức nhận món</legend>
                        <div className="checkout-place-options">
                            <label className={`checkout-place-choice${fulfillment === "dine_in" ? " is-selected" : ""}`}>
                                <input type="radio" name="order_fulfillment" value="dine_in" checked={fulfillment === "dine_in"} onChange={() => {
                                    setFulfillment("dine_in");
                                    if (!selectedTableId && tables.length) setSelectedTableId(tableQr?.id ?? tables[0].id);
                                }} />
                                <span><b>Dùng tại quán</b><small>Chọn bàn để cộng các đơn chưa thanh toán</small></span>
                            </label>
                            <label className={`checkout-place-choice${fulfillment === "pickup" ? " is-selected" : ""}`}>
                                <input type="radio" name="order_fulfillment" value="pickup" checked={fulfillment === "pickup"} onChange={() => setFulfillment("pickup")} />
                                <span><b>Mang đi</b><small>{bankTransfer ? "Thanh toán ngay sau khi gửi đơn" : "Thanh toán khi nhận món"}</small></span>
                            </label>
                        </div>
                    </fieldset>
                    {fulfillment === "dine_in" && (
                        <fieldset className="checkout-choice-group order-location-tables">
                            <legend>Chọn bàn</legend>
                            {tablesLoading ? <small>Đang tải danh sách bàn…</small> : tablesError ? <small>{tablesError}</small> : !tables.length ? <small>Quán chưa có bàn khả dụng.</small> : (
                                <div className="checkout-table-list">
                                    {tables.map(table => (
                                        <label className={`checkout-table-choice${selectedTableId === table.id ? " is-selected" : ""}`} key={table.id}>
                                            <input type="radio" name="order_table_id" value={table.id} checked={selectedTableId === table.id} onChange={() => setSelectedTableId(table.id)} />
                                            <span><b>{table.name}</b>{tableQr?.id === table.id && <small>Bàn từ mã QR đang quét</small>}</span>
                                            {selectedTableId === table.id && <i aria-hidden="true">✓</i>}
                                        </label>
                                    ))}
                                </div>
                            )}
                            {tableQr && <small className="checkout-qr-table-note">Đã chọn sẵn {tableQr.name}; bạn có thể đổi bàn.</small>}
                            {selectedTableId && <div className="checkout-balance" aria-live="polite">
                                <span>{selectedTable?.name ?? tableQr?.name ?? "Bàn"} · chưa thanh toán</span>
                                <strong>{balanceLoading ? "Đang tính…" : tableUnpaidBalance === null ? "—" : formatVnd(tableUnpaidBalance)}</strong>
                                {balanceError && <small>{balanceError}</small>}
                                <small>Chỉ tính các đơn đã gửi trước đó, chưa gồm món trong giỏ.</small>
                            </div>}
                        </fieldset>
                    )}
                </div>
            )}
        </div>
    );

    return (
        <main className="storefront">
            <header className="site-header">
                <a
                    className="brand"
                    href="#top"
                    aria-label="NHÀ HẠT DẺ - đầu trang"
                >
                    <span className="brand__mark" aria-hidden="true">
                        🌰
                    </span>
                    <span className="brand__text">
                        <strong>{storeName}</strong>
                        <small>Ăn ngon · Uống vui</small>
                    </span>
                </a>
                <nav className="desktop-nav" aria-label="Điều hướng chính">
                    <a href="#menu">Thực đơn</a>
                    <a href="#about">Về quán</a>
                </nav>
            </header>

            <section className="hero" id="top">
                <div className="hero__copy">
                    <p className="eyebrow">
                        <span className="status-dot" /> Món ngon nhà Hạt Dẻ
                    </p>
                    <h1>
                        Món ngon cho
                        <br />
                        <em>ngày thêm vui.</em>
                    </h1>
                    <p className="hero__description">
                        Khám phá món ăn và thức uống tại NHÀ HẠT DẺ. Chọn món
                        yêu thích, quán sẽ xác nhận đơn sớm nhất có thể.
                    </p>
                    <a
                        className="button button--primary hero__cta"
                        href="#menu"
                    >
                        Khám phá thực đơn <span aria-hidden="true">↓</span>
                    </a>
                    <a className="hero__track-link" href="#track-order">
                        Đã đặt món? Tra cứu đơn hàng
                    </a>
                    <div className="hero__footnote">
                        <span>✦</span> Thực đơn được quán cập nhật mỗi ngày
                    </div>
                </div>
                <div className="hero__visual" aria-hidden="true">
                    <div className="hero__sun" />
                    <div className="hero__plate">
                        <span>🍜</span>
                    </div>
                    <div className="hero__sticker hero__sticker--top">
                        VỊ NGON
                        <br />
                        THÂN QUEN
                    </div>
                    <div className="hero__sticker hero__sticker--bottom">
                        NHÀ HẠT DẺ
                        <br />
                        <small>MENU ONLINE</small>
                    </div>
                    <span className="hero__spark hero__spark--one">✳</span>
                    <span className="hero__spark hero__spark--two">✦</span>
                </div>
            </section>

            <section className="menu-section" id="menu">
                <div className="section-heading">
                    <div>
                        <p className="eyebrow">Chọn món bạn thích</p>
                        <h2>
                            Thực đơn <span>nhà mình</span>
                        </h2>
                    </div>
                    <p className="section-note">
                        Giá bán và lựa chọn món do quán cập nhật.
                    </p>
                </div>

                {loadError && (
                    <div className="backend-alert" role="alert">
                        <span
                            className="backend-alert__icon"
                            aria-hidden="true"
                        >
                            !
                        </span>
                        <div>
                            <strong>Chưa thể tải menu thật</strong>
                            <p>{loadError}</p>
                            <small>
                                Thực đơn chưa sẵn sàng. Vui lòng thử tải lại sau.
                            </small>
                        </div>
                        <button
                            className="button button--outline button--small"
                            type="button"
                            onClick={retryCatalog}
                        >
                            Thử lại
                        </button>
                    </div>
                )}

                <div className="menu-tools">
                    <div
                        className="category-list"
                        role="group"
                        aria-label="Lọc danh mục"
                    >
                        <button
                            className={
                                categoryId === "all"
                                    ? "category-chip is-active"
                                    : "category-chip"
                            }
                            type="button"
                            onClick={() => setCategoryId("all")}
                        >
                            Tất cả
                        </button>
                        {catalog?.categories.map((category) => (
                            <button
                                key={category.id}
                                className={
                                    categoryId === category.id
                                        ? "category-chip is-active"
                                        : "category-chip"
                                }
                                type="button"
                                onClick={() => setCategoryId(category.id)}
                            >
                                {category.name}
                            </button>
                        ))}
                    </div>
                    <label className="search-box">
                        <span aria-hidden="true">⌕</span>
                        <span className="sr-only">Tìm món ăn</span>
                        <input
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            placeholder="Bạn muốn ăn gì?"
                        />
                    </label>
                </div>

                {loading ? (
                    <div className="menu-state" aria-live="polite">
                        <span className="loader" />
                        <p>Đang tải thực đơn…</p>
                    </div>
                ) : !loadError && filteredProducts.length === 0 ? (
                    <div className="menu-state menu-state--empty">
                        <span aria-hidden="true">🥣</span>
                        <h3>
                            {search
                                ? "Chưa tìm thấy món phù hợp"
                                : "Thực đơn đang được cập nhật"}
                        </h3>
                        <p>
                            {search
                                ? "Thử từ khóa khác hoặc chọn danh mục khác."
                                : "Hiện chưa có món nào được mở bán."}
                        </p>
                    </div>
                ) : (
                    <div className="product-grid">
                        {filteredProducts.map((product) => (
                            <ProductCard
                                key={product.id}
                                product={product}
                                categoryName={
                                    catalog?.categories.find(
                                        (category) =>
                                            category.id === product.categoryId,
                                    )?.name ?? ""
                                }
                                onSelect={setSelectedProduct}
                            />
                        ))}
                    </div>
                )}
                <p className="menu-disclaimer">
                    Quán sẽ xác nhận tình trạng món và giá cuối cùng khi tiếp
                    nhận đơn.
                </p>
            </section>

            <section className="promise-band" aria-label="Thông tin đặt món">
                <div>
                    <span className="promise-icon">01</span>
                    <p>
                        <strong>Giá rõ ràng</strong>
                        <small>Do quán cập nhật</small>
                    </p>
                </div>
                <div>
                    <span className="promise-icon">02</span>
                    <p>
                        <strong>Tùy chọn theo món</strong>
                        <small>Chọn theo sở thích của bạn</small>
                    </p>
                </div>
                <div>
                    <span className="promise-icon">03</span>
                    <p>
                        <strong>Quán xác nhận đơn</strong>
                        <small>Kiểm tra món và giá trước khi chuẩn bị</small>
                    </p>
                </div>
            </section>

            <section
                className="order-tracker-section"
                id="track-order"
                aria-labelledby="track-order-title"
            >
                <div className="section-heading">
                    <div>
                        <p className="eyebrow">Dành cho khách đã đặt món</p>
                        <h2 id="track-order-title">
                            Tra cứu <span>đơn hàng</span>
                        </h2>
                    </div>
                    <p className="section-note">
                        Nhập mã tra cứu được cấp sau khi đặt món để xem thông
                        tin đơn hàng. Hãy giữ mã này riêng tư.
                    </p>
                </div>
                <OrderTracker receipt={orderReceipt} />
            </section>

            <footer className="site-footer" id="about">
                <div className="footer-brand">
                    <span aria-hidden="true">🌰</span>
                    <div>
                        <strong>{storeName}</strong>
                        <p>Món ăn và thức uống cho những khoảnh khắc vui.</p>
                    </div>
                </div>
                <div className="footer-detail">
                    <strong>Thông tin cửa hàng</strong>
                    <p>
                        {catalog?.storeAddress ?? "Địa chỉ đang được cập nhật."}
                    </p>
                </div>
                <div className="footer-detail">
                    <strong>Đặt món & tra cứu</strong>
                    <p>
                        <a href="#menu">Xem thực đơn</a> ·{" "}
                        <a href="#track-order">Tra cứu đơn hàng</a>
                    </p>
                </div>
                <div className="footer-detail">
                    <strong>Liên hệ</strong>
                    <p>
                        <a href="tel:0373000300">Gọi 0373 000 300</a>
                    </p>
                    <p>
                        <a
                            href="https://zalo.me/0373000300"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            Tìm NHÀ HẠT DẺ trên Zalo
                        </a>
                    </p>
                </div>
                <small className="footer-copy">© {storeName}</small>
            </footer>

            {notice && (
                <div className="toast" role="status">
                    ✓ {notice}
                </div>
            )}
            {tableQrError && (
                <p className="inline-warning" role="alert">
                    {tableQrError}
                </p>
            )}
            {selectedProduct && (
                <ProductDialog
                    product={selectedProduct}
                    categoryName={
                        catalog?.categories.find(
                            (category) =>
                                category.id === selectedProduct.categoryId,
                        )?.name ?? ""
                    }
                    onClose={() => setSelectedProduct(null)}
                    onAdd={addLine}
                />
            )}
            {cartOpen && (
                <CartDrawer
                    lines={cart}
                    catalog={catalog}
                    onClose={() => setCartOpen(false)}
                    onChangeQuantity={changeQuantity}
                    onChangeNote={changeLineNote}
                    onRemove={(key) =>
                        updateCart((current) =>
                            current.filter((line) => line.key !== key),
                        )
                    }
                    onCheckout={() => { setCartOpen(false); setCheckoutOpen(true); }}
                />
            )}
            {checkoutOpen && <div className="checkout-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setCheckoutOpen(false); }}>
                <aside className="checkout-drawer" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
                    <header className="checkout-drawer__header">
                        <div>
                            <p className="eyebrow">{fulfillment === "dine_in" ? "Gửi đơn đến bàn" : "Hoàn tất đơn mang đi"}</p>
                            {fulfillment === "dine_in" ? (
                                <details className="checkout-table-heading">
                                    <summary id="checkout-title">
                                        <h2>
                                            Đặt món tại {selectedTable?.name ?? tableQr?.name ?? "bàn"}
                                        </h2>
                                        <span aria-hidden="true">⌄</span>
                                    </summary>
                                    <div className="checkout-table-heading__popover">
                                        <fieldset className="checkout-choice-group">
                                            <legend>Chọn bàn</legend>
                                            {tablesLoading ? (
                                                <small>Đang tải danh sách bàn…</small>
                                            ) : tablesError ? (
                                                <small role="alert">{tablesError}</small>
                                            ) : tables.length === 0 ? (
                                                <small>Quán chưa có bàn khả dụng.</small>
                                            ) : (
                                                <div className="checkout-table-list">
                                                    {tables.map(table => (
                                                        <label className={`checkout-table-choice${selectedTableId === table.id ? " is-selected" : ""}`} key={table.id}>
                                                            <input
                                                                type="radio"
                                                                name="checkout_table_select"
                                                                value={table.id}
                                                                checked={selectedTableId === table.id}
                                                                onChange={event => {
                                                                    setSelectedTableId(table.id);
                                                                    const details = event.currentTarget.closest("details");
                                                                    if (details) details.open = false;
                                                                }}
                                                            />
                                                            <span><b>{table.name}</b></span>
                                                            {selectedTableId === table.id && <i aria-hidden="true">✓</i>}
                                                        </label>
                                                    ))}
                                                </div>
                                            )}
                                        </fieldset>
                                    </div>
                                </details>
                            ) : (
                                <h2 id="checkout-title">Thanh toán</h2>
                            )}
                        </div>
                        <button className="icon-button" type="button" aria-label="Đóng thanh toán" onClick={() => setCheckoutOpen(false)}>×</button>
                    </header>
                    <OnlineCheckout
                        lines={cart}
                        catalog={catalog}
                        unavailable={checkoutUnavailable}
                        receipt={cart.length ? null : orderReceipt}
                        onOrderCreated={receipt => { setOrderReceipt(receipt); updateCart(() => []); setBalanceRefresh(current => current + 1); }}
                        bankTransfer={bankTransfer}
                        fulfillment={fulfillment}
                        tableId={selectedTableId}
                        tableBalance={tableUnpaidBalance}
                        balanceLoading={balanceLoading}
                        balanceError={balanceError}
                    />
                </aside>
            </div>}
            <div className="order-action-bar" aria-label="Thao tác đặt món">
                {orderLocationSelector}
                <button className="button button--cart" type="button" onClick={() => { setCheckoutOpen(false); setCartOpen(true); }}><span aria-hidden="true">♧</span> Giỏ hàng <b>{cartCount}</b></button>
                <button className="button button--primary" type="button" onClick={() => { setCartOpen(false); setCheckoutOpen(true); }}>Thanh toán <span>{checkoutAmountLabel ? `· ${checkoutAmountLabel}` : ""}</span></button>
            </div>
        </main>
    );
}

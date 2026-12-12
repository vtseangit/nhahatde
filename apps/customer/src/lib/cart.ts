import type { CatalogOption, CatalogProduct } from "./catalog";

export const CART_STORAGE_KEY = "nha-hat-de-cart-v1";
export const MAX_CART_QUANTITY = 20;

export type CartOption = Pick<CatalogOption, "id" | "name" | "priceDeltaVnd">;

export type CartLine = {
  key: string;
  productId: string;
  productName: string;
  variantId: string;
  variantName: string;
  options: CartOption[];
  quantity: number;
  unitPriceVnd: number;
  preparationKind?: "sugar" | "spice" | "default";
  preparationLabel?: string;
  itemNote?: string;
};

export function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(amount)} ₫`;
}

export function makeCartKey(variantId: string, options: CartOption[], preparationLabel = "", itemNote = ""): string {
  const base = `${variantId}:${options.map((option) => option.id).sort().join(",")}`;
  return preparationLabel || itemNote ? `${base}:${encodeURIComponent(preparationLabel)}:${encodeURIComponent(itemNote)}` : base;
}

export function readCart(value: string | null): CartLine[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isCartLine);
  } catch {
    return [];
  }
}

function isCartLine(value: unknown): value is CartLine {
  if (!value || typeof value !== "object") return false;
  const line = value as Partial<CartLine>;
  return (
    typeof line.key === "string" &&
    typeof line.productId === "string" &&
    typeof line.productName === "string" &&
    typeof line.variantId === "string" &&
    typeof line.variantName === "string" &&
    Number.isSafeInteger(line.quantity) &&
    (line.quantity ?? 0) > 0 &&
    (line.quantity ?? MAX_CART_QUANTITY + 1) <= MAX_CART_QUANTITY &&
    Number.isSafeInteger(line.unitPriceVnd) &&
    (line.unitPriceVnd ?? -1) >= 0 &&
    Array.isArray(line.options) &&
    line.options.every(
      (option) =>
        option &&
        typeof option.id === "string" &&
        typeof option.name === "string" &&
        Number.isSafeInteger(option.priceDeltaVnd) &&
        option.priceDeltaVnd >= 0,
    ) &&
    new Set(line.options.map((option) => option.id)).size === line.options.length &&
    line.key === makeCartKey(line.variantId, line.options, line.preparationLabel, line.itemNote)
  );
}

export function currentUnitPrice(
  product: CatalogProduct,
  variantId: string,
  optionIds: string[],
): number | null {
  if (product.isCombo) return product.comboPriceVnd;
  if (!validateOptionSelection(product, optionIds).valid) return null;
  const variant = product.variants.find((item) => item.id === variantId);
  if (!variant || !variant.isAvailable) return null;
  const allowedOptions = product.optionGroups.flatMap((group) => group.options);
  let total = variant.priceVnd;
  for (const id of optionIds) {
    const option = allowedOptions.find((item) => item.id === id);
    if (!option) return null;
    total += option.priceDeltaVnd;
  }
  return total;
}

export function validateOptionSelection(
  product: CatalogProduct,
  optionIds: string[],
): { valid: true } | { valid: false; reason: "duplicate" | "unknown" | "selection-count" } {
  if (new Set(optionIds).size !== optionIds.length) {
    return { valid: false, reason: "duplicate" };
  }

  const groups = product.optionGroups;
  const groupByOptionId = new Map(
    groups.flatMap((group) => group.options.map((option) => [option.id, group] as const)),
  );

  if (optionIds.some((id) => !groupByOptionId.has(id))) {
    return { valid: false, reason: "unknown" };
  }

  for (const group of groups) {
    const count = optionIds.filter((id) => groupByOptionId.get(id)?.id === group.id).length;
    if (count < group.minSelections || count > group.maxSelections) {
      return { valid: false, reason: "selection-count" };
    }
  }

  return { valid: true };
}

export function canConfigureProduct(product: CatalogProduct): boolean {
  return product.isCombo
    ? product.comboPriceVnd !== null && !product.comboHasSelectableItems
    : product.variants.some((variant) => variant.isAvailable);
}

export type CartLineReconciliation =
  | { status: "unavailable" }
  | { status: "current" | "changed"; line: CartLine; currentPriceVnd: number };

export function reconcileCartLine(
  line: CartLine,
  product: CatalogProduct | undefined,
): CartLineReconciliation {
  if (!product || (product.isCombo && line.options.length > 0)) return { status: "unavailable" };

  const currentPriceVnd = currentUnitPrice(
    product,
    line.variantId,
    line.options.map((option) => option.id),
  );
  if (currentPriceVnd === null) return { status: "unavailable" };

  const currentVariantName = product.isCombo
    ? "Combo"
    : product.variants.find((variant) => variant.id === line.variantId)?.name;
  const currentOptions = line.options.map((option) =>
    product.optionGroups.flatMap((group) => group.options).find((item) => item.id === option.id),
  );
  if (!currentVariantName || currentOptions.some((option) => !option)) {
    return { status: "unavailable" };
  }

  const updatedLine: CartLine = {
    ...line,
    productName: product.name,
    variantName: currentVariantName,
    options: currentOptions.map((option) => ({
      id: option!.id,
      name: option!.name,
      priceDeltaVnd: option!.priceDeltaVnd,
    })),
    unitPriceVnd: currentPriceVnd,
  };
  const changed =
    updatedLine.productName !== line.productName ||
    updatedLine.variantName !== line.variantName ||
    updatedLine.unitPriceVnd !== line.unitPriceVnd ||
    updatedLine.options.some((option, index) => {
      const previous = line.options[index];
      return option.name !== previous.name || option.priceDeltaVnd !== previous.priceDeltaVnd;
    });

  return { status: changed ? "changed" : "current", line: updatedLine, currentPriceVnd };
}

const EMPTY_CART: CartLine[] = [];
let cartSnapshot: CartLine[] | null = null;
const cartListeners = new Set<() => void>();

function notifyCartListeners() {
  for (const listener of cartListeners) listener();
}

function handleStorage(event: StorageEvent) {
  if (event.key !== CART_STORAGE_KEY && event.key !== null) return;
  cartSnapshot = null;
  notifyCartListeners();
}

export function subscribeCart(listener: () => void) {
  cartListeners.add(listener);
  if (typeof window !== "undefined") window.addEventListener("storage", handleStorage);
  return () => {
    cartListeners.delete(listener);
    if (typeof window !== "undefined" && cartListeners.size === 0) {
      window.removeEventListener("storage", handleStorage);
    }
  };
}

export function getCartSnapshot(): CartLine[] {
  if (typeof window === "undefined") return EMPTY_CART;
  if (cartSnapshot === null) {
    try {
      cartSnapshot = readCart(window.localStorage.getItem(CART_STORAGE_KEY));
    } catch {
      cartSnapshot = [];
    }
  }
  return cartSnapshot;
}

export function getServerCartSnapshot(): CartLine[] {
  return EMPTY_CART;
}

export function updateCart(updater: (current: CartLine[]) => CartLine[]) {
  const next = updater([...getCartSnapshot()]);
  cartSnapshot = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Keep the cart available in memory when browser storage is unavailable.
    }
  }
  notifyCartListeners();
}

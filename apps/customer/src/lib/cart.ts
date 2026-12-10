import type { CatalogOption, CatalogProduct } from "./catalog";

export const CART_STORAGE_KEY = "nha-hat-de-cart-v1";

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
};

export function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(amount)} ₫`;
}

export function makeCartKey(variantId: string, options: CartOption[]): string {
  return `${variantId}:${options.map((option) => option.id).sort().join(",")}`;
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
    )
  );
}

export function currentUnitPrice(
  product: CatalogProduct,
  variantId: string,
  optionIds: string[],
): number | null {
  if (product.isCombo) return product.comboPriceVnd;
  const variant = product.variants.find((item) => item.id === variantId);
  if (!variant) return null;
  const allowedOptions = product.optionGroups.flatMap((group) => group.options);
  let total = variant.priceVnd;
  for (const id of optionIds) {
    const option = allowedOptions.find((item) => item.id === id);
    if (!option) return null;
    total += option.priceDeltaVnd;
  }
  return total;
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

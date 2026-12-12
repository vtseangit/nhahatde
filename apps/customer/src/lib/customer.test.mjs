import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canConfigureProduct,
  currentUnitPrice,
  formatVnd,
  makeCartKey,
  readCart,
  reconcileCartLine,
  validateOptionSelection,
} from "./cart.ts";
import {
  getPublicProductImageUrl,
  isSupabaseStorageUrl,
  parseProductImageReference,
} from "./product-image.ts";
import {
  clearOrderIdempotencyKey,
  getOrCreateOrderIdempotencyKey,
  isValidOrderLookupInput,
} from "./order-lookup.ts";

function makeProduct(overrides = {}) {
  return {
    id: "product-1",
    categoryId: "category-1",
    name: "Mì cay",
    slug: "mi-cay",
    description: null,
    imagePath: null,
    isCombo: false,
    comboPriceVnd: null,
    comboHasSelectableItems: false,
    comboComponents: [],
    variants: [{ id: "variant-1", name: "Mặc định", priceVnd: 42000, sortOrder: 0, isAvailable: true }],
    optionGroups: [
      {
        id: "group-1",
        name: "Topping",
        minSelections: 0,
        maxSelections: 2,
        required: false,
        options: [
          { id: "option-1", name: "Trân châu", priceDeltaVnd: 5000 },
          { id: "option-2", name: "Kem cheese", priceDeltaVnd: 7000 },
        ],
      },
    ],
    ...overrides,
  };
}

function makeLine(product, options = []) {
  const variantId = product.isCombo ? product.id : product.variants[0].id;
  return {
    key: makeCartKey(variantId, options),
    productId: product.id,
    productName: product.name,
    variantId,
    variantName: product.isCombo ? "Combo" : product.variants[0].name,
    options,
    quantity: 2,
    unitPriceVnd: currentUnitPrice(product, variantId, options.map((option) => option.id)) ?? 0,
  };
}

test("cart price includes selected option prices and formats VND", () => {
  const product = makeProduct();
  assert.equal(currentUnitPrice(product, "variant-1", ["option-1", "option-2"]), 54000);
  assert.equal(currentUnitPrice(product, "missing", []), null);
  const soldOut = makeProduct({ variants: [{ ...product.variants[0], isAvailable: false }] });
  assert.equal(currentUnitPrice(soldOut, "variant-1", []), null);
  assert.equal(canConfigureProduct(soldOut), false);
  assert.equal(formatVnd(54000), "54.000 ₫");
});

test("option validation rejects unknown, duplicate, and out-of-range selections", () => {
  const product = makeProduct({
    optionGroups: [{
      id: "required-group",
      name: "Độ cay",
      minSelections: 1,
      maxSelections: 1,
      required: true,
      options: [{ id: "hot", name: "Cay", priceDeltaVnd: 0 }],
    }],
  });
  assert.deepEqual(validateOptionSelection(product, []), { valid: false, reason: "selection-count" });
  assert.deepEqual(validateOptionSelection(product, ["unknown"]), { valid: false, reason: "unknown" });
  assert.deepEqual(validateOptionSelection(product, ["hot", "hot"]), { valid: false, reason: "duplicate" });
  assert.deepEqual(validateOptionSelection(product, ["hot"]), { valid: true });
  assert.equal(currentUnitPrice(product, "variant-1", []), null);
});

test("cart identity distinguishes option choices and stored quantities stay bounded", () => {
  assert.notEqual(makeCartKey("variant-1", [{ id: "a" }, { id: "b" }]), makeCartKey("variant-1", [{ id: "a" }]));
  const valid = makeLine(makeProduct());
  assert.equal(readCart(JSON.stringify([valid])).length, 1);
  assert.equal(readCart(JSON.stringify([{ ...valid, quantity: 21 }])).length, 0);
  assert.equal(readCart(JSON.stringify([{ ...valid, key: "tampered" }])).length, 0);
});

test("cart detects live price changes and removed variants", () => {
  const oldProduct = makeProduct();
  const oldLine = makeLine(oldProduct);
  const updatedProduct = makeProduct({ variants: [{ id: "variant-1", name: "Mặc định", priceVnd: 45000, sortOrder: 0, isAvailable: true }] });
  const changed = reconcileCartLine(oldLine, updatedProduct);
  assert.equal(changed.status, "changed");
  if (changed.status === "changed") assert.equal(changed.currentPriceVnd, 45000);
  assert.deepEqual(reconcileCartLine(oldLine, makeProduct({ variants: [] })), { status: "unavailable" });
});

test("selectable combos stay unavailable until the backend can honor their choices", () => {
  const combo = makeProduct({ isCombo: true, comboPriceVnd: 60000, comboHasSelectableItems: true });
  assert.equal(canConfigureProduct(combo), false);
  assert.equal(canConfigureProduct({ ...combo, comboHasSelectableItems: false }), true);
});

test("product image paths accept HTTPS, local, and Storage references but reject unsafe/payment paths", () => {
  assert.deepEqual(parseProductImageReference("/images/menu.jpg"), { kind: "url", src: "/images/menu.jpg" });
  assert.equal(parseProductImageReference("https://cdn.example/menu.jpg")?.kind, "url");
  assert.deepEqual(parseProductImageReference("product-images/menu/mi-cay.jpg"), {
    kind: "storage",
    bucket: "product-images",
    objectPath: "menu/mi-cay.jpg",
  });
  assert.equal(parseProductImageReference("payment-qr/payment/qr.png"), null);
  assert.equal(parseProductImageReference("https://gzskvmhgillocxzifjxb.supabase.co/storage/v1/object/public/payment-qr/qr.png"), null);
  assert.equal(parseProductImageReference("http://cdn.example/menu.jpg"), null);
  assert.equal(parseProductImageReference("//cdn.example/menu.jpg"), null);
  assert.equal(parseProductImageReference("product-images/../private.jpg"), null);
  assert.equal(parseProductImageReference("product-images/%252e%252e/private.jpg"), null);
  assert.deepEqual(parseProductImageReference("product-images/menu/my%20dish.jpg"), {
    kind: "storage",
    bucket: "product-images",
    objectPath: "menu/my dish.jpg",
  });
  assert.equal(isSupabaseStorageUrl("https://gzskvmhgillocxzifjxb.supabase.co/storage/v1/object/public/product-images/a.png", "https://gzskvmhgillocxzifjxb.supabase.co"), true);
  assert.equal(isSupabaseStorageUrl("https://other.example/a.png", "https://gzskvmhgillocxzifjxb.supabase.co"), false);
  assert.equal(
    getPublicProductImageUrl(
      { kind: "storage", bucket: "product-images", objectPath: "menu/my dish.jpg" },
      "https://gzskvmhgillocxzifjxb.supabase.co",
    ),
    "https://gzskvmhgillocxzifjxb.supabase.co/storage/v1/object/public/product-images/menu/my%20dish.jpg",
  );
});

test("order lookup requires a positive numeric order and a 256-bit hex token", () => {
  assert.equal(isValidOrderLookupInput("12345", "a".repeat(64)), true);
  assert.equal(isValidOrderLookupInput("0", "a".repeat(64)), false);
  assert.equal(isValidOrderLookupInput("1e3", "a".repeat(64)), false);
  assert.equal(isValidOrderLookupInput("123", "a".repeat(63)), false);
});

test("retry idempotency keys survive reload-equivalent retries without storing request PII", async () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const signature = JSON.stringify(["variant-1", "0900000000"]);
  const first = await getOrCreateOrderIdempotencyKey(signature, storage);
  const retry = await getOrCreateOrderIdempotencyKey(signature, storage);
  assert.equal(first, retry);
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify([...values.values()]).includes("0900000000"), false);
  const editedOrder = await getOrCreateOrderIdempotencyKey(JSON.stringify(["variant-2"]), storage);
  assert.notEqual(editedOrder, first);
  clearOrderIdempotencyKey(storage);
  assert.equal(values.size, 0);
});

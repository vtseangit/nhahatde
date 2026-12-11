"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { type CatalogProduct, type PublicCatalog } from "@/lib/catalog";
import OnlineCheckout, { type OnlineOrderReceipt } from "@/components/online-checkout";
import { getCatalogSnapshot, getServerCatalogSnapshot, retryCatalog, subscribeCatalog } from "@/lib/catalog-store";
import {
  currentUnitPrice,
  formatVnd,
  makeCartKey,
  getCartSnapshot,
  getServerCartSnapshot,
  subscribeCart,
  updateCart,
  type CartLine,
  type CartOption,
} from "@/lib/cart";

type SelectedOptions = Record<string, string[]>;

function imageUrl(path: string | null): string | null {
  if (!path) return null;
  if (path.startsWith("/")) return path;
  try {
    const parsed = new URL(path);
    return parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

function productSymbol(product: CatalogProduct, categoryName: string): string {
  if (product.isCombo) return "🎁";
  const text = `${product.name} ${categoryName}`.toLocaleLowerCase("vi");
  if (text.includes("mì") || text.includes("mi cay")) return "🍜";
  if (text.includes("trà") || text.includes("sữa")) return "🧋";
  if (text.includes("cá") || text.includes("viên")) return "🍢";
  return "🍟";
}

function ProductArtwork({ product, categoryName }: { product: CatalogProduct; categoryName: string }) {
  const source = imageUrl(product.imagePath);
  return (
    <div
      className={`product-art${source ? " product-art--photo" : ""}`}
      style={source ? { backgroundImage: `url("${source}")` } : undefined}
      role={source ? "img" : "presentation"}
      aria-label={source ? product.name : undefined}
    >
      {!source && <span aria-hidden="true">{productSymbol(product, categoryName)}</span>}
      {!source && <small>{categoryName || "NHÀ HẠT DẺ"}</small>}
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
    : product.variants.map((variant) => variant.priceVnd);
  const canConfigure = product.isCombo
    ? product.comboPriceVnd !== null && !product.comboHasSelectableItems
    : product.variants.length > 0;
  const priceLabel = prices.length
    ? prices.length > 1
      ? `Từ ${formatVnd(Math.min(...prices))}`
      : formatVnd(prices[0])
    : "Giá đang được cập nhật";

  return (
    <article className="product-card">
      <ProductArtwork product={product} categoryName={categoryName} />
      <div className="product-card__body">
        <div className="product-card__eyebrow">{categoryName || "Thực đơn"}</div>
        <h3>{product.name}</h3>
        <p className="product-card__description">
          {product.description || "Món ăn trong thực đơn NHÀ HẠT DẺ."}
        </p>
        <div className="product-card__bottom">
          <strong>{priceLabel}</strong>
          <button
            className="button button--small button--outline"
            type="button"
            disabled={!canConfigure}
            onClick={() => onSelect(product)}
          >
            {canConfigure ? "Chọn món" : "Đang cập nhật"}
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
  const [variantId, setVariantId] = useState(product.variants[0]?.id ?? "");
  const [selections, setSelections] = useState<SelectedOptions>(() =>
    Object.fromEntries(
      product.optionGroups.map((group) => [
        group.id,
        group.minSelections > 0 ? group.options.slice(0, group.minSelections).map((option) => option.id) : [],
      ]),
    ),
  );
  const [quantity, setQuantity] = useState(1);
  const [validationMessage, setValidationMessage] = useState("");

  const chosenOptions = product.optionGroups.flatMap((group) =>
    group.options.filter((option) => (selections[group.id] ?? []).includes(option.id)),
  );
  const selectedOptionIds = chosenOptions.map((option) => option.id);
  const unitPrice = currentUnitPrice(product, variantId, selectedOptionIds);
  const hasUnconfiguredComboChoices = product.isCombo && product.comboHasSelectableItems;
  const selectable = product.isCombo ? product.comboPriceVnd !== null : Boolean(variantId);

  function toggleOption(groupId: string, optionId: string, maxSelections: number) {
    setSelections((current) => {
      const existing = current[groupId] ?? [];
      if (existing.includes(optionId)) {
        return { ...current, [groupId]: existing.filter((id) => id !== optionId) };
      }
      if (maxSelections === 1) return { ...current, [groupId]: [optionId] };
      if (existing.length >= maxSelections) return current;
      return { ...current, [groupId]: [...existing, optionId] };
    });
    setValidationMessage("");
  }

  function addToCart() {
    const missingGroup = product.optionGroups.find(
      (group) => (selections[group.id] ?? []).length < group.minSelections,
    );
    if (missingGroup) {
      setValidationMessage(`Vui lòng chọn đủ mục “${missingGroup.name}”.`);
      return;
    }
    if (hasUnconfiguredComboChoices) {
      setValidationMessage("Lựa chọn thành phần của combo chưa được cấu hình đầy đủ.");
      return;
    }
    if (unitPrice === null) {
      setValidationMessage("Món này chưa có giá hoặc phiên bản đang bán.");
      return;
    }

    const variant = product.variants.find((item) => item.id === variantId);
    const chosen: CartOption[] = chosenOptions.map((option) => ({
      id: option.id,
      name: option.name,
      priceDeltaVnd: option.priceDeltaVnd,
    }));
    const cartVariantId = product.isCombo ? product.id : variantId;
    const cartVariantName = product.isCombo ? "Combo" : variant?.name ?? "";
    const line: CartLine = {
      key: makeCartKey(cartVariantId, chosen),
      productId: product.id,
      productName: product.name,
      variantId: cartVariantId,
      variantName: cartVariantName,
      options: chosen,
      quantity,
      unitPriceVnd: unitPrice,
    };
    onAdd(line);
    onClose();
  }

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="product-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-dialog-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button className="icon-button dialog-close" type="button" aria-label="Đóng chi tiết món" onClick={onClose}>
          ×
        </button>
        <ProductArtwork product={product} categoryName={categoryName} />
        <div className="product-dialog__content">
          <p className="eyebrow">{categoryName || "Thực đơn"}</p>
          <h2 id="product-dialog-title">{product.name}</h2>
          <p className="muted">{product.description || "Thông tin món ăn do cửa hàng cung cấp."}</p>
          {product.isCombo&&product.comboComponents.length>0&&<p className="muted">Thành phần: {product.comboComponents.map(item=>item.productName+" · "+item.variantName+" × "+item.quantity).join(", ")}</p>}

          {!product.isCombo && product.variants.length > 1 && (
            <fieldset className="choice-group">
              <legend>Chọn phiên bản</legend>
              {product.variants.map((variant) => (
                <label className="choice-row" key={variant.id}>
                  <span><input type="radio" name="variant" checked={variantId === variant.id} onChange={() => setVariantId(variant.id)} /> {variant.name}</span>
                  <strong>{formatVnd(variant.priceVnd)}</strong>
                </label>
              ))}
            </fieldset>
          )}

          {product.optionGroups.map((group) => (
            <fieldset className="choice-group" key={group.id}>
              <legend>
                {group.name} <span>{group.minSelections > 0 ? "Bắt buộc" : "Tùy chọn"}</span>
              </legend>
              {group.options.length ? group.options.map((option) => {
                const checked = (selections[group.id] ?? []).includes(option.id);
                const inputType = group.maxSelections === 1 ? "radio" : "checkbox";
                return (
                  <label className="choice-row" key={option.id}>
                    <span>
                      <input
                        type={inputType}
                        name={`option-${group.id}`}
                        checked={checked}
                        onChange={() => toggleOption(group.id, option.id, group.maxSelections)}
                      />
                      {option.name}
                    </span>
                    <strong>{option.priceDeltaVnd > 0 ? `+${formatVnd(option.priceDeltaVnd)}` : "Miễn phí"}</strong>
                  </label>
                );
              }) : <p className="muted choice-empty">Chưa có lựa chọn đang bán.</p>}
            </fieldset>
          ))}

          {hasUnconfiguredComboChoices && (
            <p className="inline-warning">Combo có lựa chọn thành phần nhưng cấu hình hiện tại chưa đủ để đặt chính xác.</p>
          )}
          <div className="dialog-actions">
            <div className="quantity-control" aria-label="Số lượng">
              <button type="button" aria-label="Giảm số lượng" onClick={() => setQuantity((value) => Math.max(1, value - 1))}>−</button>
              <span>{quantity}</span>
              <button type="button" aria-label="Tăng số lượng" onClick={() => setQuantity((value) => Math.min(20, value + 1))}>+</button>
            </div>
            <button className="button button--primary" type="button" disabled={!selectable || hasUnconfiguredComboChoices} onClick={addToCart}>
              Thêm · {unitPrice === null ? "Chưa có giá" : formatVnd(unitPrice * quantity)}
            </button>
          </div>
          {validationMessage && <p className="inline-warning" role="alert">{validationMessage}</p>}
          <p className="price-note">Giá hiển thị lấy từ menu hiện tại. Giá đặt cuối cùng cần được backend xác nhận.</p>
        </div>
      </section>
    </div>
  );
}

export type BankTransferDetails={bankName:string;bankBin:string;accountNumber:string;accountHolder:string;qrUrl:string;configVersion:string};
type StoreTable={id:string;name:string};

function CartDrawer({
  lines,
  catalog,
  onClose,
  onChangeQuantity,
  onRemove,
  receipt,
  onOrderCreated,
  bankTransfer,
  tables,
}: {
  lines: CartLine[];
  catalog: PublicCatalog | null;
  onClose: () => void;
  onChangeQuantity: (key: string, quantity: number) => void;
  onRemove: (key: string) => void;
  receipt: OnlineOrderReceipt | null;
  onOrderCreated: (receipt: OnlineOrderReceipt) => void;
  bankTransfer:BankTransferDetails|null;
  tables:StoreTable[];
}) {
  const products = catalog?.products ?? [];
  const details = lines.map((line) => {
    const product = products.find((item) => item.id === line.productId);
    const livePrice = product ? currentUnitPrice(product, line.variantId, line.options.map((option) => option.id)) : null;
    return { line, livePrice, unavailable: livePrice === null };
  });
  const total = details.reduce((sum, item) => sum + (item.livePrice ?? item.line.unitPriceVnd) * item.line.quantity, 0);
  const unavailable = details.some((item) => item.unavailable);

  return (
    <div className="drawer-backdrop" role="presentation" onMouseDown={onClose}>
      <aside className="cart-drawer" role="dialog" aria-modal="true" aria-labelledby="cart-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="cart-drawer__header">
          <div><p className="eyebrow">Giỏ món của bạn</p><h2 id="cart-title">Giỏ hàng <span>({lines.reduce((sum, line) => sum + line.quantity, 0)})</span></h2></div>
          <button className="icon-button" type="button" aria-label="Đóng giỏ hàng" onClick={onClose}>×</button>
        </div>
        {!lines.length ? (
          <div className="cart-empty"><span aria-hidden="true">🧺</span><h3>Giỏ hàng đang trống</h3><p>Chọn món từ thực đơn để bắt đầu.</p></div>
        ) : (
          <>
            <div className="cart-lines">
              {details.map(({ line, livePrice, unavailable: lineUnavailable }) => (
                <article className="cart-line" key={line.key}>
                  <div className="cart-line__main">
                    <div><h3>{line.productName}</h3><p>{line.variantName}</p>
                      {line.options.length > 0 && <small>{line.options.map((option) => option.name).join(" · ")}</small>}
                    </div>
                    <button className="text-button" type="button" onClick={() => onRemove(line.key)}>Xóa</button>
                  </div>
                  <div className="cart-line__bottom">
                    <div className="quantity-control quantity-control--compact">
                      <button type="button" aria-label={`Giảm ${line.productName}`} onClick={() => onChangeQuantity(line.key, line.quantity - 1)}>−</button>
                      <span>{line.quantity}</span>
                      <button type="button" aria-label={`Tăng ${line.productName}`} onClick={() => onChangeQuantity(line.key, line.quantity + 1)}>+</button>
                    </div>
                    <strong>{lineUnavailable ? "Cần kiểm tra giá" : formatVnd((livePrice ?? 0) * line.quantity)}</strong>
                  </div>
                  {lineUnavailable && <p className="inline-warning">Món hoặc lựa chọn này không còn trong menu hiện tại.</p>}
                </article>
              ))}
            </div>
            <div className="cart-summary">
              <div className="cart-total"><span>Tạm tính</span><strong>{formatVnd(total)}</strong></div>
              <p>Phí giao hàng và ưu đãi (nếu có) chưa được tính. Giá cuối cùng phải được backend xác nhận.</p>
            </div>
          </>
        )}
        <OnlineCheckout lines={lines} catalog={catalog} unavailable={unavailable} receipt={receipt} onOrderCreated={onOrderCreated} bankTransfer={bankTransfer} tables={tables}/>
      </aside>
    </div>
  );
}

export default function Storefront({bankTransfer,tables}:{bankTransfer:BankTransferDetails|null;tables:StoreTable[]}) {
  const catalogState = useSyncExternalStore(subscribeCatalog, getCatalogSnapshot, getServerCatalogSnapshot);
  const catalog = catalogState.status === "ready" ? catalogState.data : null;
  const loading = catalogState.status === "idle" || catalogState.status === "loading";
  const loadError = catalogState.status === "error" ? catalogState.message : "";
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("all");
  const [selectedProduct, setSelectedProduct] = useState<CatalogProduct | null>(null);
  const cart = useSyncExternalStore(subscribeCart, getCartSnapshot, getServerCartSnapshot);
  const [cartOpen, setCartOpen] = useState(false);
  const [orderReceipt, setOrderReceipt] = useState<OnlineOrderReceipt | null>(null);
  const [notice, setNotice] = useState("");



  const filteredProducts = useMemo(() => {
    if (!catalog) return [];
    const normalizedSearch = search.trim().toLocaleLowerCase("vi").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
    return catalog.products.filter((product) => {
      const categoryName = catalog.categories.find((item) => item.id === product.categoryId)?.name ?? "";
      const normalizedText = `${product.name} ${product.description ?? ""} ${categoryName}`.toLocaleLowerCase("vi").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
      return (categoryId === "all" || product.categoryId === categoryId) && normalizedText.includes(normalizedSearch);
    });
  }, [catalog, categoryId, search]);

  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);

  function addLine(line: CartLine) {
    updateCart((current) => {
      const existing = current.find((item) => item.key === line.key);
      if (!existing) return [...current, line];
      return current.map((item) => item.key === line.key
        ? { ...item, quantity: Math.min(20, item.quantity + line.quantity) }
        : item);
    });
    setNotice(`${line.productName} đã được thêm vào giỏ.`);
    window.setTimeout(() => setNotice(""), 2600);
  }

  function changeQuantity(key: string, quantity: number) {
    if (quantity < 1) {
      updateCart((current) => current.filter((line) => line.key !== key));
      return;
    }
    updateCart((current) => current.map((line) => line.key === key ? { ...line, quantity: Math.min(20, quantity) } : line));
  }

  const storeName = catalog?.storeName ?? "NHÀ HẠT DẺ";

  return (
    <main className="storefront">
      <header className="site-header">
        <a className="brand" href="#top" aria-label="NHÀ HẠT DẺ - đầu trang">
          <span className="brand__mark" aria-hidden="true">🌰</span>
          <span className="brand__text"><strong>{storeName}</strong><small>Ăn ngon · Uống vui</small></span>
        </a>
        <nav className="desktop-nav" aria-label="Điều hướng chính">
          <a href="#menu">Thực đơn</a><a href="#about">Về quán</a>
        </nav>
        <button className="button button--cart" type="button" onClick={() => setCartOpen(true)} aria-label={`Mở giỏ hàng, ${cartCount} món`}>
          <span aria-hidden="true">♧</span> Giỏ hàng <b>{cartCount}</b>
        </button>
      </header>

      <section className="hero" id="top">
        <div className="hero__copy">
          <p className="eyebrow"><span className="status-dot" /> Thực đơn từ dữ liệu cửa hàng</p>
          <h1>Món ngon cho<br /><em>ngày thêm vui.</em></h1>
          <p className="hero__description">Khám phá món ăn và thức uống tại NHÀ HẠT DẺ. Giá và lựa chọn được lấy trực tiếp từ menu đang mở bán.</p>
          <a className="button button--primary hero__cta" href="#menu">Khám phá thực đơn <span aria-hidden="true">↓</span></a>
          <div className="hero__footnote"><span>✦</span> Menu được cập nhật từ hệ thống cửa hàng</div>
        </div>
        <div className="hero__visual" aria-hidden="true">
          <div className="hero__sun" />
          <div className="hero__plate"><span>🍜</span></div>
          <div className="hero__sticker hero__sticker--top">VỊ NGON<br />THÂN QUEN</div>
          <div className="hero__sticker hero__sticker--bottom">NHÀ HẠT DẺ<br /><small>MENU ONLINE</small></div>
          <span className="hero__spark hero__spark--one">✳</span><span className="hero__spark hero__spark--two">✦</span>
        </div>
      </section>

      <section className="menu-section" id="menu">
        <div className="section-heading">
          <div><p className="eyebrow">Chọn món bạn thích</p><h2>Thực đơn <span>nhà mình</span></h2></div>
          <p className="section-note">Giá hiển thị theo cấu hình hiện tại trong cơ sở dữ liệu.</p>
        </div>

        {loadError && (
          <div className="backend-alert" role="alert">
            <span className="backend-alert__icon" aria-hidden="true">!</span>
            <div><strong>Chưa thể tải menu thật</strong><p>{loadError}</p><small>Trang không dùng sản phẩm hoặc giá mẫu. Sau khi schema và menu được triển khai, hãy tải lại trang.</small></div>
            <button className="button button--outline button--small" type="button" onClick={retryCatalog}>Thử lại</button>
          </div>
        )}

        <div className="menu-tools">
          <div className="category-list" aria-label="Lọc danh mục">
            <button className={categoryId === "all" ? "category-chip is-active" : "category-chip"} type="button" onClick={() => setCategoryId("all")}>Tất cả</button>
            {catalog?.categories.map((category) => (
              <button key={category.id} className={categoryId === category.id ? "category-chip is-active" : "category-chip"} type="button" onClick={() => setCategoryId(category.id)}>{category.name}</button>
            ))}
          </div>
          <label className="search-box"><span aria-hidden="true">⌕</span><span className="sr-only">Tìm món ăn</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Bạn muốn ăn gì?" /></label>
        </div>

        {loading ? (
          <div className="menu-state" aria-live="polite"><span className="loader" /><p>Đang tải menu từ cửa hàng…</p></div>
        ) : !loadError && filteredProducts.length === 0 ? (
          <div className="menu-state menu-state--empty"><span aria-hidden="true">🥣</span><h3>{search ? "Chưa tìm thấy món phù hợp" : "Menu đang được cập nhật"}</h3><p>{search ? "Thử từ khóa khác hoặc chọn danh mục khác." : "Chưa có món đang bán trong dữ liệu công khai của cửa hàng."}</p></div>
        ) : (
          <div className="product-grid">
            {filteredProducts.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                categoryName={catalog?.categories.find((category) => category.id === product.categoryId)?.name ?? ""}
                onSelect={setSelectedProduct}
              />
            ))}
          </div>
        )}
        <p className="menu-disclaimer">Tình trạng tồn kho theo từng món chưa được cung cấp trong menu công khai. Đơn hàng chỉ có thể được xác nhận sau khi backend kiểm tra lại giá và khả năng phục vụ.</p>
      </section>

      <section className="promise-band" aria-label="Thông tin đặt món">
        <div><span className="promise-icon">01</span><p><strong>Giá rõ ràng</strong><small>Lấy từ menu cửa hàng</small></p></div>
        <div><span className="promise-icon">02</span><p><strong>Tùy chọn theo món</strong><small>Chỉ hiện lựa chọn đã cấu hình</small></p></div>
        <div><span className="promise-icon">03</span><p><strong>Đặt món an toàn</strong><small>Chưa tạo đơn khi backend chưa sẵn sàng</small></p></div>
      </section>

      <footer className="site-footer" id="about">
        <div className="footer-brand"><span aria-hidden="true">🌰</span><div><strong>{storeName}</strong><p>Món ăn và thức uống cho những khoảnh khắc vui.</p></div></div>
        <div className="footer-detail"><strong>Thông tin cửa hàng</strong><p>{catalog?.storeAddress??"Địa chỉ chưa được cấu hình công khai."}</p></div>
        <div className="footer-detail"><strong>Đặt món & tra cứu</strong><p>Đặt món online và tra cứu đơn sẽ mở khi backend có API/RPC an toàn.</p></div>
        <small className="footer-copy">© {storeName}</small>
      </footer>

      {notice && <div className="toast" role="status">✓ {notice}</div>}
      {selectedProduct && <ProductDialog product={selectedProduct} categoryName={catalog?.categories.find((category) => category.id === selectedProduct.categoryId)?.name ?? ""} onClose={() => setSelectedProduct(null)} onAdd={addLine} />}
      {cartOpen && <CartDrawer lines={cart} catalog={catalog} bankTransfer={bankTransfer} tables={tables} onClose={() => setCartOpen(false)} onChangeQuantity={changeQuantity} onRemove={(key) => updateCart((current) => current.filter((line) => line.key !== key))} receipt={orderReceipt} onOrderCreated={(receipt) => { setOrderReceipt(receipt); updateCart(() => []); }} />}
    </main>
  );
}

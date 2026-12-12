"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useState } from "react";
import BackLink from "@/components/BackLink";
import Select from "@/components/shared/Select";
import ProductCard, { SaveButton } from "@/components/shop/ProductCard";
import QuantityInput from "@/components/shop/QuantityInput";
import { RatingSummary, VerifiedBadge } from "@/components/shop/SupplierBadges";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/lib/toast-context";
import { useBasket } from "@/lib/furniture/basket";
import { useDisplayCurrency } from "@/lib/currency/display";
import { deliveryText } from "@/lib/furniture/deliveryText";
import { FurnitureApi, STOCK_LABELS, type Product } from "@/lib/furniture/api";
import InfiniteSentinel from "@/components/shared/InfiniteSentinel";
import { useInfinitePages } from "@/lib/useInfinitePages";

/** The cheapest combination that is not sold out (the first one when all are), matching the "From" price on the listing. */
function cheapestBuyable<T extends { price: number; quantity?: number }>(variants: T[]): T {
  const buyable = variants.filter((v) => v.quantity !== 0);
  return (buyable.length ? buyable : variants).reduce((best, v) => (v.price < best.price ? v : best));
}

export default function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const money = useDisplayCurrency();
  const { id } = use(params);
  const router = useRouter();
  const { token, isAuthReady } = useAuth();
  const { showToast } = useToast();
  const cart = useBasket();
  const [state, setState] = useState<{ product?: Product; error?: string } | null>(null);
  const [related, setRelated] = useState<Product[]>([]);
  const [active, setActive] = useState(0);
  const [quantity, setQuantity] = useState("1");
  const [request, setRequest] = useState("");
  // What the buyer picked for each option, in the order of the product's options; empty until they pick (the first combination on sale shows).
  const [picked, setPicked] = useState<string[]>([]);

  useEffect(() => {
    if (!isAuthReady) return;
    let cancelled = false;
    FurnitureApi.get(id, token).then((result) => {
      if (!cancelled) setState(result.ok ? { product: result.data.product } : { error: result.error });
    });
    return () => {
      cancelled = true;
    };
  }, [id, token, isAuthReady]);

  // More to look at: the same category first, topped up with the same supplier's other products.
  const product = state?.product;
  const category = product?.category;
  const supplierId = product?.supplier?.accountId;
  useEffect(() => {
    if (!category) return;
    let cancelled = false;
    Promise.all([FurnitureApi.list({ category, limit: 8 }), supplierId ? FurnitureApi.list({ supplierId, limit: 8 }) : Promise.resolve(null)]).then(([byCategory, bySupplier]) => {
      if (cancelled) return;
      const seen = new Set<string>([id]);
      const picks: Product[] = [];
      for (const list of [byCategory, bySupplier]) {
        if (!list?.ok) continue;
        for (const candidate of list.data.products) {
          if (!seen.has(candidate.id) && picks.length < 4) {
            seen.add(candidate.id);
            picks.push(candidate);
          }
        }
      }
      setRelated(picks);
    });
    return () => {
      cancelled = true;
    };
  }, [id, category, supplierId]);

  if (!state) return <p className="py-24 text-center text-sm font-semibold text-slate-400">Loading…</p>;
  if (!product) return <p className="py-24 text-center text-sm font-semibold text-slate-500">{state.error || "Product not found."}</p>;

  const supplier = product.supplier;
  const paused = supplier?.paused === true;
  const orderable = product.status === "published" && product.stock !== "out_of_stock" && !paused && !product.hidden;
  const options = product.options ?? [];
  const variants = product.variants ?? [];
  const hasOptions = options.length > 0 && variants.length > 0;
  // The combination shown: what was picked, else the cheapest one that can be bought, so the price here is the "From" price the listing showed.
  const shown = hasOptions ? (picked.length === options.length && picked.every((value, i) => options[i].values.includes(value)) ? picked : cheapestBuyable(variants).values) : [];
  const variant = hasOptions ? variants.find((v) => v.values.every((value, i) => value === shown[i])) : undefined;
  const variantSoldOut = variant?.quantity === 0;
  const canBuy = orderable && (!hasOptions || (variant !== undefined && !variantSoldOut));
  const unitPrice = variant?.price ?? product.price;
  const left = variant ? variant.quantity : product.stock === "in_stock" ? product.quantity : undefined;
  // What each picked value means, when the supplier described it: its words, and its picture.
  const chosenDetails = hasOptions ? options.map((o, i) => o.details?.find((d) => d.value === shown[i])).filter((d): d is NonNullable<typeof d> => Boolean(d)) : [];
  const inCart = cart.lines.find((l) => l.productId === product.id && (l.variantId ?? "") === (variant?.id ?? ""))?.quantity ?? 0;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
      <BackLink fallbackHref="/shop" />
      <div className="mt-6 grid gap-10 lg:grid-cols-[1.2fr_1fr]">
        <div>
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {product.images[active] ? <img src={product.images[active]} alt={product.name} className="h-[420px] w-full rounded-2xl object-cover" /> : <div className="h-[420px] w-full rounded-2xl bg-slate-100" />}
            <SaveButton product={product} className="absolute right-4 top-4 !h-11 !w-11" />
          </div>
          {product.images.length > 1 && (
            <div className="mt-3 grid grid-cols-5 gap-3">
              {product.images.map((url, index) => (
                <button key={url} type="button" onClick={() => setActive(index)} aria-label={`Show photo ${index + 1}`} className={`overflow-hidden rounded-lg border-2 ${index === active ? "border-[#2ec440]" : "border-transparent"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt="" className="h-20 w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{product.category}</p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-900">{product.name}</h1>
          <p className="mt-4 text-2xl font-black text-slate-900">{hasOptions && !variant ? `From ${money.format(product.price, product.currency)}` : money.format(unitPrice, product.currency)}</p>
          {hasOptions && !variant && <p className="mt-3 text-sm font-bold text-red-600">This combination is not available.</p>}
          <p className={`mt-2 text-sm font-bold ${product.stock === "out_of_stock" || variantSoldOut ? "text-red-600" : "text-slate-600"}`}>
            {variantSoldOut ? "Sold out" : STOCK_LABELS[product.stock]}
            {product.stock === "made_to_order" && product.leadTimeDays ? ` · ready in about ${product.leadTimeDays} days` : ""}
            {left !== undefined && left > 0 && left <= 5 ? ` · only ${left} left` : ""}
          </p>
          {supplier?.delivery?.set && (
            <p className="mt-1 text-sm text-slate-500">
              {deliveryText(supplier.delivery, money.format)}
            </p>
          )}
          {paused && <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-800">This shop is not taking orders right now.</p>}
          {product.hidden && <p className="mt-3 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-bold text-red-700">Hidden from buyers{product.hiddenReason ? `: ${product.hiddenReason}` : ""}</p>}
          {product.status !== "published" && <p className="mt-2 inline-block rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-700">Draft, only you can see this</p>}
          {chosenDetails.some((d) => d.description) && (
            <div className="mt-6 space-y-2">
              {chosenDetails.filter((d) => d.description).map((d) => (
                <p key={d.value} className="whitespace-pre-line text-sm leading-7 text-slate-800">
                  <span className="font-bold">{d.value}: </span>
                  {d.description}
                </p>
              ))}
            </div>
          )}
          {product.description && <p className={`${chosenDetails.some((d) => d.description) ? "mt-3" : "mt-6"} whitespace-pre-line text-sm leading-7 text-slate-600`}>{product.description}</p>}

          {(canBuy || hasOptions) && (
            <div className="mt-6 space-y-3">
              {!hasOptions && (
                <label className="block text-xs font-bold uppercase tracking-wide text-slate-500">
                  Size or type you need
                  <input
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-normal normal-case tracking-normal text-slate-800 outline-none focus:border-[#2ec440]"
                    placeholder="For example: 25 mm elbow, or a queen size 160 x 200 cm"
                    maxLength={120}
                    value={request}
                    onChange={(e) => setRequest(e.target.value)}
                  />
                  <span className="mt-1 block text-[11px] font-normal normal-case tracking-normal text-slate-400">Optional. The supplier sees it with your order.</span>
                </label>
              )}
              <div className="flex flex-wrap items-end gap-3">
                {hasOptions &&
                  options.map((option, index) => (
                    <label key={option.name} className="block w-36 text-xs font-bold uppercase tracking-wide text-slate-500">
                      {option.name}
                      <Select
                        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm normal-case tracking-normal text-slate-800"
                        value={shown[index]}
                        aria-label={option.name}
                        onChange={(e) => {
                          const next = [...shown];
                          next[index] = e.target.value;
                          setPicked(next);
                          setQuantity("1");
                          // A value with its own picture shows that picture.
                          const picture = option.details?.find((d) => d.value === e.target.value)?.image;
                          const at = picture ? product.images.indexOf(picture) : -1;
                          if (at >= 0) setActive(at);
                        }}
                      >
                        {option.values.map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </Select>
                    </label>
                  ))}
                {canBuy && (
                <div className="block text-xs font-bold uppercase tracking-wide text-slate-500">
                  Quantity
                  <div className="mt-1.5">
                    <QuantityInput value={Number(quantity) || 1} onChange={(n) => setQuantity(String(n))} max={product.stock === "in_stock" && left !== undefined ? Math.min(9999, Math.max(left, 1)) : 9999} />
                  </div>
                </div>
                )}
                {canBuy && (
                <button
                  type="button"
                  onClick={() => {
                    cart.add(product, Number(quantity), variant, hasOptions ? undefined : request);
                    showToast(`${product.name}${variant ? ` (${variant.label})` : ""} added to your cart.`);
                  }}
                  className="min-h-11 min-w-[9rem] flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 transition-colors hover:border-[#2ec440] hover:text-[#219b31]"
                >
                  Add to cart
                </button>
                )}
              </div>
              {canBuy && (<>
              <button
                type="button"
                onClick={() => {
                  cart.add(product, Number(quantity), variant, hasOptions ? undefined : request);
                  router.push("/shop/checkout");
                }}
                className="min-h-11 w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white shadow-lg transition-colors hover:bg-[#2ec440]"
              >
                Buy now
              </button>
              {inCart > 0 && (
                <p className="text-sm font-semibold text-slate-500">
                  {inCart} in your cart.{" "}
                  <Link href="/shop/cart" className="font-bold text-[#219b31] hover:underline">
                    View cart
                  </Link>
                </p>
              )}
              </>)}
            </div>
          )}

          {supplier && (
            <div className="mt-8 flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4">
              {supplier.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={supplier.logoUrl} alt="" className="h-12 w-12 rounded-full object-cover" />
              ) : (
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 font-black text-slate-500">{supplier.companyName.charAt(0)}</span>
              )}
              <div className="min-w-0">
                <Link href={`/shop/supplier/${supplier.accountId}`} className="flex flex-wrap items-center gap-2 font-bold text-slate-900 hover:underline">
                  <span className="truncate">{supplier.companyName}</span>
                  {supplier.verified && <VerifiedBadge />}
                </Link>
                <p className="flex flex-wrap items-center gap-x-3 truncate text-sm text-slate-500">
                  <span>{[supplier.city, supplier.country].filter(Boolean).join(", ")}</span>
                  <RatingSummary rating={supplier.rating} />
                </p>
              </div>
              <Link href={`/shop/supplier/${supplier.accountId}`} className="ml-auto shrink-0 text-sm font-bold text-[#219b31] hover:underline">
                View shop
              </Link>
            </div>
          )}
        </div>
      </div>

      {related.length > 0 && (
        <section className="mt-14">
          <h2 className="text-xl font-black text-slate-900">You might also like</h2>
          <div className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {related.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      )}

      <MoreFromShop exclude={[product.id, ...related.map((r) => r.id)]} />
    </main>
  );
}

/** The rest of the shop under a product, newest first, loading more as the buyer scrolls, so the page never ends in a dead end. */
function MoreFromShop({ exclude }: { exclude: string[] }) {
  const money = useDisplayCurrency();
  const feed = useInfinitePages<Product>(
    `more|${money.currency ?? ""}`,
    (page) =>
      FurnitureApi.list({ sort: "newest", page, limit: 24, inCurrency: money.currency ?? undefined }).then((result) =>
        result.ok ? { ok: true as const, items: result.data.products, total: result.data.total } : { ok: false as const, error: result.error },
      ),
    (item) => item.id,
  );
  const items = feed.items.filter((item) => !exclude.includes(item.id));
  if (items.length === 0) return null;
  return (
    <section className="mt-14">
      <h2 className="text-xl font-black text-slate-900">More from the shop</h2>
      <div className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((item) => (
          <ProductCard key={item.id} product={item} />
        ))}
      </div>
      <InfiniteSentinel onVisible={feed.loadMore} hasMore={feed.hasMore} loading={feed.loadingMore} />
    </section>
  );
}

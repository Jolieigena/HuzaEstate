"use client";

import Link from "next/link";
import ImageDropArea from "@/components/shared/ImageDropArea";
import { useEffect, useId, useRef, useState } from "react";
import Dialog from "@/components/Dialog";
import Select from "@/components/shared/Select";
import { CurrencySelect, DaysSelect, useCurrencyChoice } from "@/components/designs/fields";
import { Card, EmptyState, PageFrame, PrimaryButton, SecondaryButton, fieldClass } from "@/components/professional/ui";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/lib/toast-context";
import { uploadProfessionalImage } from "@/lib/professional/api";
import { useShopTabs, useSuggestedCategories } from "@/lib/furniture/groups";
import ProductOptionsEditor, { initialOptions, optionInputs, optionsReady } from "@/components/supplier/ProductOptionsEditor";
import { FurnitureApi, STOCK_LABELS, formatPrice, type Product, type ProductInput, type StockStatus } from "@/lib/furniture/api";
import { useLanguage } from "@/lib/i18n/language";
import { SuppliersApi } from "@/lib/suppliers/api";

const MAX_IMAGES = 6;

/** What a supplier sells: list furniture with photos and a price, and publish it to the catalogue. */
export default function SupplierProductsPage() {
  const { t } = useLanguage();
  const { token, isAuthReady } = useAuth();
  const { showToast } = useToast();
  const [products, setProducts] = useState<Product[] | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [reload, setReload] = useState(0);
  // A paused shop is left out of the catalogue, so none of these products can be seen or ordered while it is.
  const [shopPaused, setShopPaused] = useState(false);
  // A shop whose company profile is not finished is left out of the catalogue, however its products are marked.
  const [profileIncomplete, setProfileIncomplete] = useState(false);
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    if (!isAuthReady || !token) return;
    let cancelled = false;
    FurnitureApi.mine(token).then((result) => {
      if (cancelled) return;
      if (result.ok) setProducts(result.data.products);
      else setError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, [isAuthReady, token, reload]);

  useEffect(() => {
    if (!isAuthReady || !token) return;
    let cancelled = false;
    SuppliersApi.getMine(token).then((result) => {
      if (cancelled || !result.ok) return;
      setShopPaused(result.data.profile?.paused === true);
      setProfileIncomplete(!result.data.profile?.completedAt);
    });
    return () => {
      cancelled = true;
    };
  }, [isAuthReady, token]);

  const openShop = async () => {
    if (!token) return;
    setOpening(true);
    const result = await SuppliersApi.setPaused(token, false);
    setOpening(false);
    if (!result.ok) {
      showToast(result.error, "error");
      return;
    }
    setShopPaused(false);
    showToast(t("Shop is open again."));
  };

  const remove = async (product: Product) => {
    if (!token || !window.confirm(t("Delete \"{name}\"?", { name: product.name }))) return;
    const result = await FurnitureApi.remove(token, product.id);
    if (!result.ok) showToast(result.error, "error");
    else {
      showToast(t("Product deleted."));
      setReload((n) => n + 1);
    }
  };

  const setAvailable = async (product: Product, available: boolean) => {
    if (!token) return;
    const result = await FurnitureApi.setAvailability(token, product.id, available);
    if (!result.ok) {
      showToast(result.error, "error");
      // Out because the count reached zero: the way back is to set a new count.
      if (available && product.quantity !== undefined && product.quantity <= 0) setEditing(product);
      return;
    }
    showToast(available ? t("Back in stock.") : t("Marked out of stock."));
    setReload((n) => n + 1);
  };

  const setStatus = async (product: Product, status: "draft" | "published") => {
    if (!token) return;
    const result = await FurnitureApi.update(token, product.id, { ...toInput(product), status });
    if (!result.ok) showToast(result.error, "error");
    else {
      showToast(status === "published" ? (result.data.product.review === "approved" ? "Product published." : "Sent for review. It goes live when it is approved.") : "Product hidden from the catalogue.");
      setReload((n) => n + 1);
    }
  };

  return (
    <PageFrame
      title={t("Products")}
      action={
        <PrimaryButton type="button" onClick={() => setEditing("new")}>
          {t("Add a product")}
        </PrimaryButton>
      }
    >
      {shopPaused && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4">
          <p className="font-black text-amber-800">{t("Your shop is paused: buyers cannot see or order your products.")}</p>
          <button type="button" disabled={opening} onClick={openShop} className="min-h-11 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#2ec440] disabled:opacity-50">
            {t("Open shop")}
          </button>
        </div>
      )}
      {profileIncomplete && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4">
          <p className="font-black text-amber-800">{t("Buyers cannot see your products yet: finish your company profile.")}</p>
          <Link href="/supplier/profile" className="inline-flex min-h-11 items-center rounded-xl bg-slate-900 px-4 text-sm font-bold text-white transition-colors hover:bg-[#2ec440]">
            {t("Company profile")}
          </Link>
        </div>
      )}
      {(products ?? []).some((p) => p.status === "published" && p.review === "pending") && (
        <p role="status" className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 font-black text-amber-800">
          {t("{count} of your products are waiting for review. Buyers see them once Huza Estate approves them, and you get a notification.", { count: (products ?? []).filter((p) => p.status === "published" && p.review === "pending").length })}
        </p>
      )}
      {error ? (
        <p className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{error}</p>
      ) : products === null ? (
        <p className="py-10 text-center text-sm font-semibold text-slate-400">{t("Loading…")}</p>
      ) : products.length === 0 ? (
        <EmptyState
          title={t("No products yet")}
          action={
            <PrimaryButton type="button" onClick={() => setEditing("new")}>
              {t("Add a product")}
            </PrimaryButton>
          }
        />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {products.map((product) => (
            <Card key={product.id} className="flex flex-col overflow-hidden !p-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {product.images[0] ? <img src={product.images[0]} alt="" className="h-44 w-full object-cover" /> : <div className="h-44 w-full bg-slate-100" />}
              <div className="flex flex-1 flex-col p-5">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{product.category}</span>
                  {product.hidden ? (
                    <span className="rounded-full bg-red-50 px-2.5 py-1 text-xs font-bold text-red-700">{t("Taken down")}</span>
                  ) : product.status === "published" && product.review && product.review !== "approved" ? (
                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${product.review === "rejected" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"}`}>
                      {product.review === "pending" ? t("Waiting for review") : product.review === "changes_requested" ? t("Changes needed") : t("Not approved")}
                    </span>
                  ) : profileIncomplete && product.status === "published" ? (
                    <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-700">{t("Hidden: profile not finished")}</span>
                  ) : shopPaused && product.status === "published" ? (
                    <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-700">{t("Hidden: shop paused")}</span>
                  ) : (
                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${product.status === "published" ? "bg-[#2ec440]/10 text-[#219b31]" : "bg-slate-100 text-slate-500"}`}>{product.status === "published" ? t("In the shop") : t("Draft")}</span>
                  )}
                </div>
                <h3 className="font-black text-slate-900">{product.name}</h3>
                <p className="mt-1 text-sm font-semibold text-slate-700">
                  {(product.variants ?? []).length > 0 ? "From " : ""}{formatPrice(product.price, product.currency)} <span className="font-normal text-slate-400">· {STOCK_LABELS[product.stock]}</span>
                </p>
                {product.hidden && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{product.hiddenReason || "Taken down by the platform."}</p>}
                {product.status === "published" && (product.review === "changes_requested" || product.review === "rejected") && product.reviewNote && (
                  <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">{product.reviewNote}</p>
                )}
                {product.quantity !== undefined && (
                  <p className={`mt-1 text-xs font-bold ${product.quantity === 0 ? "text-red-600" : product.quantity <= (product.lowStockAt ?? 3) ? "text-amber-600" : "text-slate-500"}`}>
                    {product.quantity === 0 ? t("Sold out") : product.quantity <= (product.lowStockAt ?? 3) ? t("Running low: {count} left", { count: product.quantity }) : t("{count} in stock", { count: product.quantity })}
                  </p>
                )}
                <div className="mt-auto flex flex-wrap gap-2 pt-4">
                  <SecondaryButton type="button" className="min-h-9 px-3 py-1.5" onClick={() => setEditing(product)}>
                    {t("Edit")}
                  </SecondaryButton>
                  <SecondaryButton type="button" className="min-h-9 px-3 py-1.5" onClick={() => setAvailable(product, product.stock === "out_of_stock")}>
                    {product.stock === "out_of_stock" ? t("Back in stock") : t("Mark out of stock")}
                  </SecondaryButton>
                  <SecondaryButton type="button" className="min-h-9 px-3 py-1.5" onClick={() => setStatus(product, product.status === "published" ? "draft" : "published")}>
                    {product.status === "published" ? t("Hide") : t("Publish")}
                  </SecondaryButton>
                  <SecondaryButton type="button" className="min-h-9 px-3 py-1.5 hover:!border-red-300 hover:!text-red-600" onClick={() => remove(product)}>
                    {t("Delete")}
                  </SecondaryButton>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <ProductDialog
        editing={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          setReload((n) => n + 1);
        }}
      />
    </PageFrame>
  );
}

function toInput(product: Product): ProductInput {
  return { name: product.name, description: product.description, category: product.category, images: product.images, price: product.price, currency: product.currency, stock: product.stock, leadTimeDays: product.leadTimeDays, quantity: product.quantity, lowStockAt: product.lowStockAt, status: product.status, ...((product.variants ?? []).length > 0 ? { options: product.options, variants: (product.variants ?? []).map((v) => ({ values: v.values, price: v.price, quantity: v.quantity })) } : {}) };
}

function ProductDialog({ editing, onClose, onSaved }: { editing: Product | "new" | null; onClose: () => void; onSaved: () => void }) {
  const titleId = useId();
  return (
    <Dialog open={editing !== null} onClose={onClose} labelledBy={titleId} panelClassName="max-w-2xl">
      {editing && <ProductForm key={editing === "new" ? "new" : editing.id} titleId={titleId} product={editing === "new" ? null : editing} onClose={onClose} onSaved={onSaved} />}
    </Dialog>
  );
}

function ProductForm({ titleId, product, onClose, onSaved }: { titleId: string; product: Product | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useLanguage();
  const { token } = useAuth();
  const { showToast } = useToast();
  const MAKING_TIMES = [3, 7, 14, 21, 30, 45, 60, 90].map((d) => ({ value: String(d), label: t("{count} days", { count: d }) }));
  const fileInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(product?.name ?? "");
  const [category, setCategory] = useState(product?.category ?? "");
  const suggestedCategories = useSuggestedCategories();
  const tabs = useShopTabs();
  const [optionState, setOptionState] = useState(() => initialOptions(product));
  const [description, setDescription] = useState(product?.description ?? "");
  const [images, setImages] = useState<string[]>(product?.images ?? []);
  const [priceText, setPriceText] = useState(product ? String(product.price) : "");
  const { currency, setCurrency } = useCurrencyChoice(product?.currency ?? "");
  const [stock, setStock] = useState<StockStatus>(product?.stock ?? "in_stock");
  const [leadTime, setLeadTime] = useState(product?.leadTimeDays !== undefined ? String(product.leadTimeDays) : "14");
  const [quantityText, setQuantityText] = useState(product?.quantity !== undefined ? String(product.quantity) : "");
  const [lowText, setLowText] = useState(product?.lowStockAt !== undefined ? String(product.lowStockAt) : "3");
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const addImages = async (files: FileList | File[] | null) => {
    if (!files || !token) return;
    const room = MAX_IMAGES - images.length;
    if (files.length > room) showToast(t(room === 1 ? "Only {room} more photo fits ({max} per product). The rest were skipped." : "Only {room} more photos fit ({max} per product). The rest were skipped.", { room, max: MAX_IMAGES }), "error");
    setUploading(true);
    setError("");
    try {
      const urls: string[] = [];
      for (const file of Array.from(files).slice(0, room)) urls.push(await uploadProfessionalImage(file, file.type || "image/jpeg", token));
      setImages((current) => [...current, ...urls]);
    } catch (e) {
      showToast(e instanceof Error ? e.message : t("Upload failed. Please try again."), "error");
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const save = async (status: "draft" | "published") => {
    if (!token) return;
    setBusy(true);
    setError("");
    const input: ProductInput = { name: name.trim(), description: description.trim(), category: category.trim(), images, price: hasOptions ? 0 : Number(priceText), currency, stock, ...(stock === "made_to_order" ? { leadTimeDays: Number(leadTime) } : {}), ...(!hasOptions && stock === "in_stock" && quantityText.trim() !== "" ? { quantity: Number(quantityText), lowStockAt: Number(lowText || "3") } : {}), ...optionInputs(optionState.options, optionState.edits), status };
    const result = product ? await FurnitureApi.update(token, product.id, input) : await FurnitureApi.create(token, input);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    showToast(status === "published" ? (result.data.product.review === "approved" ? t("Product published.") : t("Sent for review. It goes live when it is approved.")) : t("Product saved."));
    onSaved();
  };

  // Size, type and the like are offered for building materials (and kept on a product that already has them), not for furniture.
  const hasOptions = optionState.options.length > 0;
  const allowsOptions = hasOptions || (tabs?.groups ?? []).some((g) => g.name.toLowerCase() !== "furniture" && g.categories.some((c) => c.name.toLowerCase() === category.trim().toLowerCase()));
  const complete = name.trim() !== "" && category.trim() !== "" && (hasOptions ? optionsReady(optionState.options, optionState.edits) : Number(priceText) > 0);

  return (
    <div className="flex max-h-[88vh] flex-col p-6">
      <h2 id={titleId} className="mb-4 pr-6 text-lg font-semibold text-slate-900">
        {product ? t("Edit product") : t("Add a product")}
      </h2>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
        <label className="block text-sm font-bold text-slate-700">
          {t("Name")}
          <input className={`${fieldClass} mt-1`} value={name} maxLength={120} autoFocus onChange={(e) => setName(e.target.value)} />
        </label>

        <ImageDropArea onFiles={(files) => void addImages(files)} disabled={uploading}>
          <p className="text-sm font-bold text-slate-700">
            Photos <span className="font-normal text-slate-400">({images.length}/{MAX_IMAGES})</span>
          </p>
          <div className="mt-2 grid grid-cols-3 gap-3 sm:grid-cols-4">
            {images.map((url, index) => (
              <div key={url} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt="" className="h-24 w-full rounded-lg object-cover" />
                <button type="button" aria-label={t("Remove photo")} onClick={() => setImages((current) => current.filter((_, i) => i !== index))} className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/80 text-xs font-bold text-white hover:bg-red-600">
                  ×
                </button>
                {index === 0 && <span className="absolute bottom-1 left-1 rounded bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-bold text-white">{t("Cover")}</span>}
              </div>
            ))}
            {images.length < MAX_IMAGES && (
              <button type="button" disabled={uploading} onClick={() => fileInput.current?.click()} className="flex h-24 items-center justify-center rounded-lg border-2 border-dashed border-slate-300 text-sm font-bold text-slate-500 hover:border-[#2ec440] hover:text-[#219b31] disabled:opacity-50">
                {uploading ? t("Uploading…") : "+ Add"}
              </button>
            )}
          </div>
          <input ref={fileInput} type="file" accept="image/*" multiple className="hidden" onChange={(e) => addImages(e.target.files)} />
        </ImageDropArea>

        {name.trim() !== "" && (
          <>
            <label className="block text-sm font-bold text-slate-700">
              {t("Category")}
              <input className={`${fieldClass} mt-1`} list="product-categories" value={category} maxLength={60} placeholder={t("Choose or type a category")} aria-label={t("Category")} onChange={(e) => setCategory(e.target.value)} />
              <datalist id="product-categories">
                {suggestedCategories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
            {category.trim() !== "" && (
              <>
                <div className={hasOptions ? "grid grid-cols-[7rem] gap-3" : "grid grid-cols-[1fr_7rem] gap-3"}>
                  {!hasOptions && (
                    <label className="block text-sm font-bold text-slate-700">
                      {t("Price")}
                      <input className={`${fieldClass} mt-1`} inputMode="decimal" value={priceText} onChange={(e) => setPriceText(e.target.value.replace(/[^\d.]/g, ""))} />
                    </label>
                  )}
                  <label className="block text-sm font-bold text-slate-700">
                    {t("Currency")}
                    <CurrencySelect className={`${fieldClass} mt-1`} value={currency} onChange={setCurrency} />
                  </label>
                </div>
                {allowsOptions && <ProductOptionsEditor options={optionState.options} edits={optionState.edits} currency={currency} images={images} onChange={(options, edits) => setOptionState({ options, edits })} />}
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm font-bold text-slate-700">
                    {t("Availability")}
                    <Select className={`${fieldClass} mt-1`} value={stock} aria-label={t("Availability")} onChange={(e) => setStock(e.target.value as StockStatus)}>
                      {(Object.keys(STOCK_LABELS) as StockStatus[]).map((s) => (
                        <option key={s} value={s}>
                          {STOCK_LABELS[s]}
                        </option>
                      ))}
                    </Select>
                  </label>
                  {stock === "made_to_order" && (
                    <label className="block text-sm font-bold text-slate-700">
                      {t("Ready in")}
                      <DaysSelect className={`${fieldClass} mt-1`} ariaLabel={t("Ready in")} value={leadTime} onChange={setLeadTime} options={MAKING_TIMES} />
                    </label>
                  )}
                  {stock === "in_stock" && !hasOptions && (
                    <label className="block text-sm font-bold text-slate-700">
                      How many in stock <span className="font-normal text-slate-400">(optional)</span>
                      <input className={`${fieldClass} mt-1`} inputMode="numeric" value={quantityText} maxLength={6} onChange={(e) => setQuantityText(e.target.value.replace(/\D/g, ""))} />
                    </label>
                  )}
                </div>
                {stock === "in_stock" && !hasOptions && quantityText.trim() !== "" && (
                  <label className="block text-sm font-bold text-slate-700 sm:max-w-xs">
                    {t("Warn me when this many are left")}
                    <input className={`${fieldClass} mt-1`} inputMode="numeric" value={lowText} maxLength={4} onChange={(e) => setLowText(e.target.value.replace(/\D/g, ""))} />
                  </label>
                )}
                <label className="block text-sm font-bold text-slate-700">
                  Description <span className="font-normal text-slate-400">(optional)</span>
                  <textarea className={`${fieldClass} mt-1 min-h-24 resize-y font-normal`} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
                </label>
              </>
            )}
          </>
        )}
        {error && <p className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
      </div>

      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <SecondaryButton type="button" onClick={onClose}>
          {t("Cancel")}
        </SecondaryButton>
        <SecondaryButton type="button" disabled={busy || uploading || !complete} onClick={() => save("draft")}>
          {t("Save as draft")}
        </SecondaryButton>
        <PrimaryButton type="button" disabled={busy || uploading || !complete || images.length === 0} onClick={() => save("published")}>
          {busy ? t("Saving…") : t("Publish")}
        </PrimaryButton>
      </div>
    </div>
  );
}

import { filterInitialProducts, getInitialFacets, getInitialProduct } from "./initialProducts";

// access-service client for the furniture catalogue (suppliers sell, anyone browses) and order requests.

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8081/api/access-service";

/** Suggested categories. A product's category can be anything a supplier types. */
export const FURNITURE_CATEGORIES = ["Sofas & seating", "Beds & mattresses", "Tables & desks", "Storage & wardrobes", "Kitchen furniture", "Lighting", "Rugs & curtains", "Decor & accessories", "Outdoor furniture", "Office furniture", "Wall art & paintings", "Stones", "Cement", "Nails", "Timber", "Steel bars", "Bricks", "Sand", "Water", "Roofing", "Plumbing & sanitary", "Electrical fittings", "Paints", "Wood doors", "Frame doors", "Glass sheets", "Guardrails", "Tiles", "FPC", "Ceilings & wall panels"];

export type StockStatus = "in_stock" | "made_to_order" | "out_of_stock";
export const STOCK_LABELS: Record<StockStatus, string> = { in_stock: "In stock", made_to_order: "Made to order", out_of_stock: "Out of stock" };

export interface ProductSupplier {
  accountId: string;
  companyName: string;
  logoUrl?: string;
  city?: string;
  country?: string;
  /** Checked by the platform. */
  verified?: boolean;
  /** The shop is switched off: nothing can be ordered from it. */
  paused?: boolean;
  rating?: Rating;
  /** What delivery costs: a flat fee per order, free above an order value. A fee of 0 means free delivery. */
  delivery?: SupplierDelivery;
}

export interface Rating {
  average: number;
  count: number;
}

export interface Review {
  id: string;
  orderId: string;
  supplierId: string;
  clientName: string;
  rating: number;
  comment: string;
  items: string[];
  reply?: string;
  repliedAt?: string;
  createdAt: string;
}

export interface Storefront {
  accountId: string;
  companyName: string;
  logoUrl?: string;
  bio: string;
  categories: string[];
  city?: string;
  country?: string;
  verified: boolean;
  paused: boolean;
  delivery: SupplierDelivery;
  rating: Rating;
  productCount: number;
  memberSince?: string;
}

export type ProductReview = "pending" | "approved" | "changes_requested" | "rejected";

export interface ModerationProduct {
  id: string;
  name: string;
  category: string;
  image?: string;
  price: number;
  currency: string;
  supplierId: string;
  supplierName: string;
  hidden: boolean;
  hiddenReason?: string;
  hiddenAt?: string;
  /** Where it is in review before going live. */
  review: ProductReview;
  reviewNote?: string;
  updatedAt: string;
}

export interface Insights {
  days: number;
  granularity: "day" | "month";
  currencies: string[];
  series: { currency: string; date: string; revenue: number; orders: number }[];
  totals: { currency: string; orders: number; value: number; paidOrders: number; paidValue: number; averageOrder: number }[];
  status: Record<string, number>;
  bestSellers: { productId: string; currency: string; name: string; image?: string; units: number; revenue: number }[];
}

/** A place with its own delivery cost: a flat fee, or a share (percent) of the order value. */
export interface DeliveryArea {
  /** The country (empty: the supplier's own) and the place in it (empty: the whole country). */
  country?: string;
  place?: string;
  fee?: number;
  percent?: number;
  /** The currency of this place's flat fee. */
  currency?: string;
  /** How many days delivery takes to this place. */
  days?: number;
}

export interface SupplierDelivery {
  fee: number;
  currency?: string;
  freeOver?: number;
  /** Places that cost something other than the fee above. */
  areas?: DeliveryArea[];
  /** How many days delivery takes to the other places. */
  days?: number;
  /** The supplier has entered their delivery. When false, nothing is known and nothing is said about delivery. */
  set?: boolean;
}

/** A choice a buyer makes on a product, such as Size with 12 mm and 16 mm. */
export interface ProductOption {
  name: string;
  values: string[];
  /** What a value means, shown when the buyer picks it: its own words and one of the product's pictures. */
  details?: { value: string; description?: string; image?: string }[];
}

/** One combination of the options that is on sale, with its own price and, when the supplier counts it, its own stock. */
export interface ProductVariant {
  id: string;
  values: string[];
  label: string;
  price: number;
  quantity?: number;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  category: string;
  images: string[];
  /** With options, the lowest price of the combinations. */
  price: number;
  options?: ProductOption[];
  variants?: ProductVariant[];
  currency: string;
  stock: StockStatus;
  /** How many are left, when the supplier counts them. */
  quantity?: number;
  lowStockAt?: number;
  leadTimeDays?: number;
  status: "draft" | "published";
  /** Taken down by the platform, with the reason (only the supplier sees their own hidden products). */
  hidden?: boolean;
  hiddenReason?: string;
  /** Review before buyers see it: a product is live only when this is "approved". The note says what was asked or why. */
  review?: ProductReview;
  reviewNote?: string;
  supplier?: ProductSupplier;
  createdAt: string;
}

export interface ProductInput {
  name: string;
  description: string;
  category: string;
  images: string[];
  price: number;
  options?: ProductOption[];
  variants?: { values: string[]; price: number; quantity?: number }[];
  currency: string;
  stock: StockStatus;
  /** Leave out when the supplier does not count stock. */
  quantity?: number;
  lowStockAt?: number;
  leadTimeDays?: number;
  status: "draft" | "published";
}

export type ProductSort = "newest" | "price_asc" | "price_desc" | "name";

export interface ProductQuery {
  category?: string;
  /** A shop tab: every category it lists. "other" is the categories no tab lists. */
  group?: string;
  supplierId?: string;
  country?: string;
  availability?: "available" | "";
  currency?: string;
  /** Read min/max and the price sort in this currency, across products priced in any currency. */
  inCurrency?: string;
  minPrice?: number | "";
  maxPrice?: number | "";
  search?: string;
  sort?: ProductSort | "";
  page?: number;
  limit?: number;
}

export interface ProductList {
  products: Product[];
  total: number;
  page: number;
  limit: number;
}

export interface ProductFacets {
  categories: { name: string; count: number }[];
  suppliers: { id: string; name: string; count: number }[];
  countries: { name: string; count: number }[];
  currencies: { code: string; count: number }[];
  available: number;
  total: number;
}

/** One tab of the shop and the categories in its dropdown, each with how many products are live in it. */
export interface ShopGroup {
  id: string;
  name: string;
  categories: { name: string; count: number }[];
}

export interface ShopTabs {
  groups: ShopGroup[];
  /** Categories that products use but no tab lists. */
  other: { name: string; count: number }[];
}

/** What an administrator sends to change the tabs. A category with `was` set is a rename of that category. */
export interface ShopGroupInput {
  id?: string;
  name: string;
  categories: { name: string; was?: string }[];
}

export type OrderStatus = "requested" | "confirmed" | "shipped" | "declined" | "completed" | "cancelled";
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = { requested: "Waiting for the supplier", confirmed: "Confirmed", shipped: "On its way", declined: "Declined", completed: "Delivered", cancelled: "Cancelled" };

export interface OrderMessage {
  from: "client" | "supplier";
  text: string;
  at: string;
}

export type PaymentStatus = "unpaid" | "pending" | "paid" | "refunded";

/** How an order was paid, for showing next to "Paid". */
export function paymentMethodLabel(method?: string): string {
  return method ? method.replace(/_/g, " ").toLowerCase() : "";
}

export interface OrderItem {
  productId: string;
  /** The options the buyer chose, such as "16 mm · Ribbed". */
  variantLabel?: string;
  name: string;
  image?: string;
  unitPrice: number;
  quantity: number;
}

export interface Order {
  id: string;
  /** The country the order is delivered to. */
  country?: string;
  supplierId: string;
  supplierName?: string;
  /** Only the supplier who has to deliver the order sees these. */
  clientName?: string;
  clientEmail?: string;
  clientPhone?: string;
  city: string;
  address: string;
  mapLink?: string;
  note: string;
  items: OrderItem[];
  currency: string;
  /** The items, the supplier's delivery fee, and the total the client pays. */
  subtotal: number;
  deliveryFee: number;
  total: number;
  status: OrderStatus;
  confirmedAt?: string;
  shippedAt?: string;
  completedAt?: string;
  /** Who is bringing the order and how to reach them, written by the supplier when it is sent out. */
  trackingNote?: string;
  messages: OrderMessage[];
  /** The buyer's review of this order, once given. */
  review?: Review;
  reply: string;
  deliveryDays?: number;
  paymentStatus: PaymentStatus;
  /** True when the client can pay this order online right now. */
  payable: boolean;
  paymentMethod?: string;
  paidAt?: string;
  /** The money is being sent back to the buyer. */
  refundPending?: boolean;
  refundedAt?: string;
  /** Only in the supplier's and staff's view: what the platform kept, what the supplier receives, and when they were paid. */
  platformFee?: number;
  supplierNet?: number;
  paidOutAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrdersTrackResult {
  orders: Order[];
  total: number;
  page: number;
  limit: number;
  /** Money for orders that are still going ahead, per currency. */
  summary: { currency: string; paidTotal: number; paidOrders: number; waitingTotal: number; waitingOrders: number }[];
}

/** Where a paid order's money is: not delivered yet, ready to be paid to the supplier, paid out, or sent back to the buyer. */
export type EarningStage = "awaiting_delivery" | "ready" | "paid_out" | "refunded" | "refund_pending" | "other";
export const EARNING_STAGE_LABELS: Record<EarningStage, string> = { awaiting_delivery: "Awaiting delivery", ready: "Ready for payout", paid_out: "Paid out", refunded: "Refunded", refund_pending: "Refund pending", other: "—" };

export interface EarningTotals {
  currency: string;
  awaitingDelivery: number;
  ready: number;
  paidOut: number;
  /** Money sent back to buyers, in full. */
  refunded: number;
  /** What the platform kept on the orders that count. */
  fees: number;
  readyOrders: number;
}

export interface EarningOrder {
  id: string;
  clientName: string;
  currency: string;
  total: number;
  fee: number;
  net: number;
  status: OrderStatus;
  stage: EarningStage;
  items: number;
  paidAt?: string;
  paidOutAt?: string;
  refundedAt?: string;
  createdAt: string;
}

export interface Payout {
  id: string;
  supplierId: string;
  supplierName?: string;
  currency: string;
  amount: number;
  orders: number;
  reference: string;
  note?: string;
  paidByName?: string;
  paidAt: string;
}

export interface Earnings {
  totals: EarningTotals[];
  orders: EarningOrder[];
  payouts: Payout[];
}

export interface PayoutSummary {
  suppliers: { supplierId: string; supplierName: string; currencies: EarningTotals[] }[];
  refundsPending: { id: string; supplierId: string; supplierName: string; clientName: string; currency: string; total: number; error?: string; updatedAt: string }[];
}

/** What one basket line costs right now. */
export interface QuoteLine {
  productId: string;
  variantId?: string;
  unitPrice: number;
  currency: string;
  /** How many the supplier has, when they keep count. */
  available?: number;
}

/** What a basket costs for one supplier, with their delivery fee. */
export interface OrderQuote {
  supplierId: string;
  supplierName: string;
  currency: string;
  subtotal: number;
  deliveryFee: number;
  /** Orders above this value are delivered free. */
  freeOver?: number;
  /** How many days delivery takes to the buyer's city, when the supplier gave it. */
  deliveryDays?: number;
  /** The supplier has entered their delivery: without it nothing is said about it. */
  deliverySet?: boolean;
  total: number;
}

export interface OrderInput {
  items: { productId: string; variantId?: string; quantity: number; name?: string; request?: string }[];
  city: string;
  country?: string;
  address?: string;
  location?: { lat: number; lng: number };
  phone: string;
  note?: string;
}

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

async function call<T>(path: string, init: { token?: string | null; method?: string; body?: unknown } = {}): Promise<Result<T>> {
  try {
    const res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? "GET",
      headers: { ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}), ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}) },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    if (!res.ok) {
      let message = "Something went wrong. Please try again.";
      try {
        const data = await res.json();
        message = Array.isArray(data?.message) ? data.message.join(" ") : data?.message || data?.error || message;
      } catch {
        // keep the default message
      }
      return { ok: false, error: message };
    }
    return { ok: true, data: (await res.json()) as T };
  } catch {
    return { ok: false, error: "Could not reach the server. Please try again." };
  }
}

export function formatPrice(amount: number, currency: string): string {
  const text = Math.round(amount).toLocaleString("en-US");
  return currency === "USD" ? `$${text}` : `${currency} ${text}`;
}

export const FurnitureApi = {
  list: async (query: ProductQuery = {}): Promise<Result<ProductList>> => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== "") params.set(key, String(value));
    const text = params.toString();
    const result = await call<ProductList>(`/furniture${text ? `?${text}` : ""}`);
    if (!result.ok || result.data.products.length === 0) {
      return { ok: true, data: filterInitialProducts(query) };
    }
    return result;
  },
  filters: async (): Promise<Result<ProductFacets>> => {
    const result = await call<ProductFacets>("/furniture/filters");
    if (!result.ok || result.data.total === 0) {
      return { ok: true, data: getInitialFacets() };
    }
    return result;
  },
  groups: () => call<ShopTabs>("/furniture/groups"),
  saveGroups: (token: string, groups: ShopGroupInput[]) => call<{ groups: { id: string; name: string; categories: string[] }[] }>("/furniture/groups", { token, method: "PUT", body: { groups } }),
  mine: (token: string) => call<{ products: Product[] }>("/furniture/me", { token }),
  get: async (id: string, token?: string | null): Promise<Result<{ product: Product }>> => {
    const result = await call<{ product: Product }>(`/furniture/${encodeURIComponent(id)}`, { token });
    if (!result.ok) {
      const fallback = getInitialProduct(id);
      if (fallback) return { ok: true, data: { product: fallback } };
    }
    return result;
  },
  create: (token: string, input: ProductInput) => call<{ product: Product }>("/furniture", { token, method: "POST", body: input }),
  update: (token: string, id: string, input: ProductInput) => call<{ product: Product }>(`/furniture/${encodeURIComponent(id)}`, { token, method: "PUT", body: input }),
  setAvailability: (token: string, id: string, available: boolean) => call<{ product: Product }>(`/furniture/${encodeURIComponent(id)}/availability`, { token, method: "PUT", body: { available } }),
  remove: (token: string, id: string) => call<{ deleted: boolean }>(`/furniture/${encodeURIComponent(id)}`, { token, method: "DELETE" }),

  createOrder: (token: string, input: OrderInput) => call<{ orders: Order[] }>("/furniture/orders", { token, method: "POST", body: input }),
  myOrders: (token: string) => call<{ orders: Order[] }>("/furniture/orders/mine", { token }),
  trackOrders: (token: string, query: { supplierId?: string; status?: string; paymentStatus?: string; page?: number; limit?: number }) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== "") params.set(key, String(value));
    return call<OrdersTrackResult>(`/furniture/orders/track?${params.toString()}`, { token });
  },
  earningsMine: (token: string) => call<Earnings>("/furniture/earnings/mine", { token }),
  payoutSummary: (token: string) => call<PayoutSummary>("/furniture/payouts/summary", { token }),
  listPayouts: (token: string, query: { supplierId?: string; page?: number; limit?: number } = {}) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== "") params.set(key, String(value));
    return call<{ payouts: Payout[]; total: number; page: number; limit: number }>(`/furniture/payouts?${params.toString()}`, { token });
  },
  createPayout: (token: string, input: { supplierId: string; currency: string; reference: string; note?: string; orderIds?: string[] }) => call<{ payout: Payout }>("/furniture/payouts", { token, method: "POST", body: input }),
  retryRefund: (token: string, orderId: string) => call<{ refunded: boolean; paymentStatus: PaymentStatus; error?: string }>(`/furniture/orders/${encodeURIComponent(orderId)}/retry-refund`, { token, method: "POST" }),
  quoteOrder: (token: string, items: { productId: string; variantId?: string; quantity: number; name?: string }[], city?: string, country?: string) => call<{ groups: OrderQuote[]; lines?: QuoteLine[] }>("/furniture/orders/quote", { token, method: "POST", body: { items, ...(city ? { city } : {}), ...(country ? { country } : {}) } }),
  shipOrder: (token: string, id: string, trackingNote?: string) => call<{ order: Order }>(`/furniture/orders/${encodeURIComponent(id)}/ship`, { token, method: "POST", body: { trackingNote } }),
  postMessage: (token: string, id: string, text: string) => call<{ order: Order }>(`/furniture/orders/${encodeURIComponent(id)}/messages`, { token, method: "POST", body: { text } }),
  incomingOrders: (token: string) => call<{ orders: Order[] }>("/furniture/orders/incoming", { token }),
  confirmOrder: (token: string, id: string, input: { message?: string; deliveryDays?: number }) => call<{ order: Order }>(`/furniture/orders/${encodeURIComponent(id)}/confirm`, { token, method: "POST", body: input }),
  declineOrder: (token: string, id: string, message?: string) => call<{ order: Order }>(`/furniture/orders/${encodeURIComponent(id)}/decline`, { token, method: "POST", body: { message } }),
  completeOrder: (token: string, id: string) => call<{ order: Order }>(`/furniture/orders/${encodeURIComponent(id)}/complete`, { token, method: "POST" }),
  payOrder: (token: string, id: string) => call<{ paymentLinkUrl: string; invoiceNumber: string }>(`/furniture/orders/${encodeURIComponent(id)}/pay`, { token, method: "POST" }),
  refreshPayment: (token: string, id: string) => call<{ paymentStatus: PaymentStatus }>(`/furniture/orders/${encodeURIComponent(id)}/refresh-payment`, { token, method: "POST" }),
  cancelOrder: (token: string, id: string) => call<{ order: Order }>(`/furniture/orders/${encodeURIComponent(id)}/cancel`, { token, method: "POST" }),

  storefront: (id: string) => call<{ supplier: Storefront }>(`/furniture/storefront/${encodeURIComponent(id)}`),
  reviews: (supplierId: string, page = 1) => call<{ reviews: Review[]; total: number; page: number; limit: number; rating: Rating }>(`/furniture/reviews?supplierId=${encodeURIComponent(supplierId)}&page=${page}`),
  reviewsReceived: (token: string) => call<{ reviews: Review[]; rating: Rating; stars: Record<string, number>; unanswered: number }>("/furniture/reviews/received", { token }),
  reviewOrder: (token: string, orderId: string, input: { rating: number; comment?: string }) => call<{ review: Review }>(`/furniture/orders/${encodeURIComponent(orderId)}/review`, { token, method: "POST", body: input }),
  replyToReview: (token: string, id: string, reply: string) => call<{ review: Review }>(`/furniture/reviews/${encodeURIComponent(id)}/reply`, { token, method: "POST", body: { reply } }),
  insights: (token: string, days: number) => call<Insights>(`/furniture/insights?days=${days}`, { token }),
  moderationList: (token: string, query: { supplierId?: string; search?: string; state?: string; page?: number; limit?: number }) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== "") params.set(key, String(value));
    return call<{ products: ModerationProduct[]; total: number; hiddenCount: number; pendingCount: number; page: number; limit: number }>(`/furniture/moderation/products?${params.toString()}`, { token });
  },
  hideProduct: (token: string, id: string, reason: string) => call<{ hidden: boolean }>(`/furniture/moderation/products/${encodeURIComponent(id)}/hide`, { token, method: "POST", body: { reason } }),
  /** Staff decide on a product that is waiting for review. Asking for changes or rejecting needs a reason. */
  reviewProduct: (token: string, id: string, decision: "approve" | "request_changes" | "reject", reason?: string) =>
    call<{ review: ProductReview }>(`/furniture/moderation/products/${encodeURIComponent(id)}/review`, { token, method: "POST", body: { decision, reason } }),
  restoreProduct: (token: string, id: string) => call<{ hidden: boolean }>(`/furniture/moderation/products/${encodeURIComponent(id)}/restore`, { token, method: "POST" }),
};

/**
 * payflowApi.ts
 * Typed client for the Payflow FastAPI contract (Backend System Architecture v1.0).
 * - USE_MOCK = true  -> in-memory mock that enforces the same rules as the backend
 * - USE_MOCK = false -> real fetch calls to API_BASE
 * Money is ALWAYS a decimal string ("100.00"), never a JS float.
 */

export const USE_MOCK = true;
export const API_BASE = "http://localhost:8000";

/* ---------- Types (mirror the contract) ---------- */
export type Money = string; // "100.00"
export type PaymentMethod = "cash" | "mobile_money" | "card";
export type SaleStatus = "completed" | "voided" | "refunded";

export type ApiErrorCode =
  | "insufficient_stock" | "business_suspended" | "forbidden"
  | "validation_error" | "duplicate_submission" | "not_found";

export class ApiError extends Error {
  code: ApiErrorCode;
  fields: Record<string, string>;
  status: number;
  constructor(code: ApiErrorCode, message: string, fields: Record<string, string> = {}, status = 400) {
    super(message);
    this.code = code;
    this.fields = fields;
    this.status = status;
  }
}

export interface Product { id: string; sku: string; name: string; unit_price: Money; reorder_level: number; quantity_on_hand: number; }
export interface CheckoutRequest {
  store_id: string; shift_id: string; customer_id: string | null;
  lines: { product_id: string; quantity: number }[];
  payment: { method: PaymentMethod; amount: Money; simulated: boolean };
}
export interface ReceiptLine { name: string; quantity: number; unit_price: Money; line_total: Money; }
export interface Receipt {
  receipt_no: string; issued_at: string; lines: ReceiptLine[]; total: Money;
  payment_method: PaymentMethod; payment_status: "completed" | "pending"; is_simulated: boolean;
}
export interface Sale {
  id: string; receipt_no: string; created_at: string; status: SaleStatus; total: Money;
  lines: ReceiptLine[]; payment_method: PaymentMethod; is_simulated: boolean;
  adjustment_reason?: string;
}
export interface CheckoutResponse { sale: Sale; receipt: Receipt; }
export interface Shift { id: string; store_id: string; cashier: string; opened_at: string; closed_at: string | null; opening_float: Money; closing_cash: Money | null; }
export interface PlatformBusiness { id: string; name: string; status: "active" | "suspended"; suspended_reason: string | null; }
export interface AuditEvent { id: string; at: string; actor: string; action: string; entity_type: string; entity_id: string; reason: string; }

/* ---------- Public API (what the UI imports) ---------- */
export interface PayflowApi {
  listProducts(businessId: string): Promise<Product[]>;
  checkout(businessId: string, body: CheckoutRequest, idempotencyKey: string): Promise<CheckoutResponse>;
  listSales(businessId: string): Promise<Sale[]>;
  voidSale(businessId: string, saleId: string, reason: string): Promise<Sale>;
  refundSale(businessId: string, saleId: string, reason: string): Promise<Sale>;
  openShift(businessId: string, body: { store_id: string; cashier: string; opening_float: Money }): Promise<Shift>;
  closeShift(businessId: string, shiftId: string, closing_cash: Money): Promise<Shift>;
  listBusinesses(): Promise<PlatformBusiness[]>;
  suspendBusiness(id: string, reason: string): Promise<PlatformBusiness>;
  reactivateBusiness(id: string, reason: string): Promise<PlatformBusiness>;
  listAudit(): Promise<AuditEvent[]>;
}

/** Create one key per checkout ATTEMPT (when cashier presses Charge); reuse it on retry. */
export const newIdempotencyKey = () =>
  (globalThis.crypto?.randomUUID?.() ?? `k-${Date.now()}-${Math.random().toString(16).slice(2)}`);

/** Decimal-safe helpers: work in integer ngwee to avoid float drift. */
export const toNgwee = (m: Money) => Math.round(parseFloat(m) * 100);
export const fromNgwee = (n: number): Money => (n / 100).toFixed(2);
export const formatK = (m: Money) => `K ${m}`;

/* ---------- Real client ---------- */
let accessToken = "";
export const setAccessToken = (t: string) => { accessToken = t; };

async function http<T>(path: string, init: RequestInit = {}, idem?: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...(idem ? { "Idempotency-Key": idem } : {}),
    },
  });
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    throw new ApiError(e.code ?? "validation_error", e.message ?? "Request failed", e.fields ?? {}, res.status);
  }
  return res.json();
}

const realApi: PayflowApi = {
  listProducts: (b) => http(`/businesses/${b}/products`),
  checkout: (b, body, k) => http(`/businesses/${b}/sales/checkout`, { method: "POST", body: JSON.stringify(body) }, k),
  listSales: (b) => http(`/businesses/${b}/sales`),
  voidSale: (b, id, reason) => http(`/businesses/${b}/sales/${id}/void`, { method: "POST", body: JSON.stringify({ reason }) }),
  refundSale: (b, id, reason) => http(`/businesses/${b}/sales/${id}/refund`, { method: "POST", body: JSON.stringify({ reason }) }),
  openShift: (b, body) => http(`/businesses/${b}/shifts/open`, { method: "POST", body: JSON.stringify(body) }),
  closeShift: (b, id, closing_cash) => http(`/businesses/${b}/shifts/close`, { method: "POST", body: JSON.stringify({ shift_id: id, closing_cash }) }),
  listBusinesses: () => http(`/platform/businesses`),
  suspendBusiness: (id, reason) => http(`/platform/businesses/${id}/suspend`, { method: "POST", body: JSON.stringify({ reason }) }),
  reactivateBusiness: (id, reason) => http(`/platform/businesses/${id}/reactivate`, { method: "POST", body: JSON.stringify({ reason }) }),
  listAudit: () => http(`/platform/audit`), // confirm this endpoint with Titus; not listed in section 8
};

/* ---------- Mock server (same rules as the backend) ---------- */
const delay = (ms = 150) => new Promise((r) => setTimeout(r, ms));
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

const db = {
  products: [
    { id: "p1", sku: "OIL-1L", name: "Cooking Oil 1L", unit_price: "50.00", reorder_level: 5, quantity_on_hand: 10 },
    { id: "p2", sku: "MAIZE-5", name: "Maize Meal 5kg", unit_price: "95.00", reorder_level: 8, quantity_on_hand: 24 },
    { id: "p3", sku: "SUGAR-2", name: "Sugar 2kg", unit_price: "60.00", reorder_level: 6, quantity_on_hand: 4 },
    { id: "p4", sku: "SOAP", name: "Soap Bar", unit_price: "18.00", reorder_level: 10, quantity_on_hand: 40 },
  ] as Product[],
  sales: [] as Sale[],
  byKey: new Map<string, CheckoutResponse>(), // unique (business_id, idempotency_key)
  receiptCounter: 1047,
  businesses: [
    { id: "b1", name: "Empro Mini Market", status: "active", suspended_reason: null },
    { id: "b2", name: "Kitwe Fresh Foods", status: "active", suspended_reason: null },
    { id: "b3", name: "Lusaka Hardware Hub", status: "suspended", suspended_reason: "Unpaid subscription" },
  ] as PlatformBusiness[],
  audit: [] as AuditEvent[],
};

const requireReason = (reason: string) => {
  if (reason.trim().length < 3) throw new ApiError("validation_error", "A reason is required.", { reason: "Enter at least 3 characters." }, 422);
};
const logAudit = (actor: string, action: string, entity_type: string, entity_id: string, reason: string) =>
  db.audit.unshift({ id: `a${db.audit.length + 1}`, at: new Date().toISOString(), actor, action, entity_type, entity_id, reason });

const mockApi: PayflowApi = {
  async listProducts() { await delay(); return clone(db.products); },

  async checkout(businessId, body, key) {
    await delay();
    const biz = db.businesses.find((b) => b.id === businessId);
    if (biz?.status === "suspended") throw new ApiError("business_suspended", "This business is suspended.", {}, 403);

    // 1. Idempotency: same key returns the same sale, deducts nothing
    const prior = db.byKey.get(`${businessId}:${key}`);
    if (prior) return clone(prior);

    if (body.lines.length === 0) throw new ApiError("validation_error", "Add at least one item.", { lines: "empty" }, 422);

    // 2 + 3. Server prices everything; stock guard is all-or-nothing
    const priced = body.lines.map((l) => {
      const p = db.products.find((x) => x.id === l.product_id);
      if (!p) throw new ApiError("not_found", "Product not found.", { product_id: l.product_id }, 404);
      if (l.quantity < 1) throw new ApiError("validation_error", "Quantity must be at least 1.", { quantity: "min 1" }, 422);
      if (p.quantity_on_hand < l.quantity)
        throw new ApiError("insufficient_stock", `Only ${p.quantity_on_hand} of ${p.name} left.`, { product_id: p.id }, 409);
      return { p, l };
    });
    const total = priced.reduce((s, { p, l }) => s + toNgwee(p.unit_price) * l.quantity, 0);

    // 4. Write (one "transaction")
    priced.forEach(({ p, l }) => { p.quantity_on_hand -= l.quantity; });
    db.receiptCounter += 1;
    const receipt_no = `RCPT-${String(db.receiptCounter).padStart(5, "0")}`;
    const lines: ReceiptLine[] = priced.map(({ p, l }) => ({
      name: p.name, quantity: l.quantity, unit_price: p.unit_price, line_total: fromNgwee(toNgwee(p.unit_price) * l.quantity),
    }));
    const now = new Date().toISOString();

    // Only cash or explicitly simulated payments may complete
    const completes = body.payment.method === "cash" || body.payment.simulated;
    const sale: Sale = {
      id: `S-${db.receiptCounter}`, receipt_no, created_at: now, status: "completed", total: fromNgwee(total),
      lines, payment_method: body.payment.method, is_simulated: body.payment.simulated,
    };
    const receipt: Receipt = {
      receipt_no, issued_at: now, lines, total: sale.total, payment_method: body.payment.method,
      payment_status: completes ? "completed" : "pending", is_simulated: body.payment.simulated,
    };
    db.sales.unshift(sale);
    const res = { sale, receipt };
    db.byKey.set(`${businessId}:${key}`, res);
    return clone(res); // 5. Respond
  },

  async listSales() { await delay(); return clone(db.sales); },

  async voidSale(_b, saleId, reason) {
    await delay();
    requireReason(reason);
    const s = db.sales.find((x) => x.id === saleId);
    if (!s) throw new ApiError("not_found", "Sale not found.", {}, 404);
    if (s.status !== "completed") throw new ApiError("validation_error", "Only completed sales can be voided.", {}, 422);
    s.status = "voided"; s.adjustment_reason = reason.trim();
    // reversing stock movement, nothing deleted
    s.lines.forEach((l) => { const p = db.products.find((x) => x.name === l.name); if (p) p.quantity_on_hand += l.quantity; });
    logAudit("cashier:demo", "void_sale", "sale", s.id, reason.trim());
    return clone(s);
  },

  async refundSale(_b, saleId, reason) {
    await delay();
    requireReason(reason);
    const s = db.sales.find((x) => x.id === saleId);
    if (!s) throw new ApiError("not_found", "Sale not found.", {}, 404);
    if (s.status !== "completed") throw new ApiError("validation_error", "Only completed sales can be refunded.", {}, 422);
    s.status = "refunded"; s.adjustment_reason = reason.trim();
    s.lines.forEach((l) => { const p = db.products.find((x) => x.name === l.name); if (p) p.quantity_on_hand += l.quantity; });
    logAudit("cashier:demo", "refund_sale", "sale", s.id, reason.trim());
    return clone(s);
  },

  async openShift(_b, body) {
    await delay();
    if (toNgwee(body.opening_float) < 0) throw new ApiError("validation_error", "Opening float cannot be negative.", { opening_float: "min 0" }, 422);
    const sh: Shift = { id: `sh-${Date.now()}`, store_id: body.store_id, cashier: body.cashier, opened_at: new Date().toISOString(), closed_at: null, opening_float: body.opening_float, closing_cash: null };
    return clone(sh);
  },

  async closeShift(_b, id, closing_cash) {
    await delay();
    return { id, store_id: "s1", cashier: "", opened_at: "", closed_at: new Date().toISOString(), opening_float: "0.00", closing_cash };
  },

  async listBusinesses() { await delay(); return clone(db.businesses); }, // platform admin sees status only, never transactions

  async suspendBusiness(id, reason) {
    await delay(); requireReason(reason);
    const b = db.businesses.find((x) => x.id === id); if (!b) throw new ApiError("not_found", "Business not found.", {}, 404);
    b.status = "suspended"; b.suspended_reason = reason.trim();
    logAudit("platform_admin", "suspend_business", "business", id, reason.trim());
    return clone(b);
  },

  async reactivateBusiness(id, reason) {
    await delay(); requireReason(reason);
    const b = db.businesses.find((x) => x.id === id); if (!b) throw new ApiError("not_found", "Business not found.", {}, 404);
    b.status = "active"; b.suspended_reason = null;
    logAudit("platform_admin", "reactivate_business", "business", id, reason.trim());
    return clone(b);
  },

  async listAudit() { await delay(); return clone(db.audit); },
};

export const api: PayflowApi = USE_MOCK ? mockApi : realApi;

/* ---------- Usage in the POS screen ----------
 *
 * const [attemptKey, setAttemptKey] = useState(newIdempotencyKey());
 *
 * async function charge() {
 *   try {
 *     const { sale, receipt } = await api.checkout(BUSINESS_ID, {
 *       store_id: STORE_ID, shift_id: SHIFT_ID, customer_id: null,
 *       lines: cart.map(l => ({ product_id: l.productId, quantity: l.qty })),
 *       payment: { method: "cash", amount: totalString, simulated: true },
 *     }, attemptKey);
 *     showReceipt(receipt);
 *     setAttemptKey(newIdempotencyKey());          // new key only after success
 *   } catch (e) {
 *     if (e instanceof ApiError && e.code === "insufficient_stock") toast(e.message);
 *     // on a network error, KEEP attemptKey and let the cashier retry safely
 *   }
 * }
 */

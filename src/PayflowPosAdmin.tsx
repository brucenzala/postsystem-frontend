import { useCallback, useEffect, useMemo, useState } from "react";
import {
  api, ApiError, newIdempotencyKey, toNgwee, fromNgwee, formatK,
  type Product, type Sale, type Receipt, type Shift, type PaymentMethod,
  type PlatformBusiness, type AuditEvent,
} from "./payflowApi";

/* Demo identifiers: replace with values from login / business setup */
const BUSINESS_ID = "b1";
const STORE_ID = "s1";

type View = "pos" | "sales" | "admin";
type Reasoning =
  | { kind: "void" | "refund"; sale: Sale }
  | { kind: "suspend" | "reactivate"; biz: PlatformBusiness }
  | null;

const fmtDate = (iso: string) => new Date(iso).toLocaleString("en-ZM", { dateStyle: "medium", timeStyle: "short" });
const methodLabel = (m: PaymentMethod) => (m === "cash" ? "Cash" : m === "mobile_money" ? "Mobile money (simulated)" : "Card (simulated)");

const css = `
:root{--navy:#14213D;--blue:#2563EB;--teal:#0F766E;--amber:#F59E0B;--bg:#F4F7FB;--line:#E2E8F0;--ink:#172033;--red:#B91C1C}
.pf *{box-sizing:border-box}
.pf{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:var(--bg);min-height:100vh;display:grid;grid-template-columns:220px 1fr}
.pf button{font:inherit;cursor:pointer}
.pf :focus-visible{outline:3px solid var(--blue);outline-offset:2px}
.side{background:var(--navy);color:#fff;padding:20px 12px;display:flex;flex-direction:column;gap:4px}
.brand{font-size:22px;font-weight:700;letter-spacing:-.02em;padding:0 10px 18px}
.side button{background:transparent;color:#cbd5e1;border:0;text-align:left;padding:10px 12px;border-radius:8px}
.side button[aria-current=page]{background:var(--blue);color:#fff}
.side .grp{font-size:12px;color:#94A3B8;padding:14px 12px 4px}
.main{display:flex;flex-direction:column;min-width:0}
.bar{background:#fff;border-bottom:1px solid var(--line);padding:12px 20px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.bar h1{font-size:18px;margin:0}
.bar .sp{margin-left:auto;font-size:14px;color:#475569;display:flex;gap:12px;align-items:center}
.banner{background:#FEF3C7;color:#78350F;padding:8px 20px;font-size:14px;border-bottom:1px solid #FDE68A}
.wrap{padding:20px}
.pos{display:grid;grid-template-columns:1fr 360px;gap:20px;align-items:start}
@media(max-width:980px){.pos{grid-template-columns:1fr}}
@media(max-width:760px){.pf{grid-template-columns:1fr}.side{flex-direction:row;flex-wrap:wrap;padding:10px}.brand{padding:6px 10px}.side .grp{display:none}}
.card{background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px}
.card h2{margin:0 0 12px;font-size:16px}
.pf input,.pf select,.pf textarea{width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:8px;font:inherit;background:#fff}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;margin-top:14px}
.prod{text-align:left;background:#fff;border:1px solid var(--line);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:4px}
.prod:hover:not(:disabled){border-color:var(--blue)}
.prod:disabled{opacity:.5;cursor:not-allowed}
.pr{color:var(--blue);font-weight:600}
.badge{display:inline-block;font-size:12px;padding:2px 8px;border-radius:99px;font-weight:600;width:fit-content}
.ok{background:#CCFBF1;color:var(--teal)}.low{background:#FEF3C7;color:#92400E}.out{background:#FEE2E2;color:var(--red)}
.line{display:flex;align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid var(--line)}
.line .n{flex:1}
.qty{display:flex;align-items:center;gap:6px}
.qty button{width:28px;height:28px;border:1px solid var(--line);background:#fff;border-radius:6px}
.qty button:disabled{opacity:.4;cursor:not-allowed}
.total{display:flex;justify-content:space-between;font-size:22px;font-weight:700;padding:14px 0}
.btn{border:0;border-radius:10px;padding:11px 16px;font-weight:600;background:var(--blue);color:#fff}
.btn:disabled{background:#94A3B8;cursor:not-allowed}
.btn.full{width:100%;font-size:17px;padding:14px}
.btn.ghost{background:#fff;color:var(--ink);border:1px solid var(--line)}
.btn.danger{background:var(--red)}.btn.teal{background:var(--teal)}
.btn.sm{padding:6px 10px;font-size:13px}
.empty{color:#64748B;padding:12px 0;font-size:14px}
table{width:100%;border-collapse:collapse;font-size:14px}
th,td{text-align:left;padding:10px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:#475569;font-weight:600}
tr.click{cursor:pointer}tr.click:hover{background:#F8FAFC}
.overlay{position:fixed;inset:0;background:rgba(20,33,61,.55);display:grid;place-items:center;padding:16px;z-index:10}
.modal{background:#fff;border-radius:14px;padding:22px;width:100%;max-width:440px;max-height:92vh;overflow:auto}
.modal h3{margin:0 0 6px}
.row{display:flex;gap:10px;margin-top:16px;justify-content:flex-end;flex-wrap:wrap}
.rcpt{font-family:ui-monospace,Menlo,monospace;font-size:13px;border:1px dashed #94A3B8;border-radius:8px;padding:12px;margin:12px 0}
.rcpt div{display:flex;justify-content:space-between}
.demo{justify-content:center!important;font-weight:700;color:#92400E;background:#FEF3C7;margin:8px 0;padding:4px}
.stack{display:grid;gap:20px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px}
.stat{background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px}
.stat .v{font-size:28px;font-weight:700;margin-top:4px}
.err{color:var(--red);font-size:13px;margin-top:6px}
.msg{padding:10px 14px;border-radius:8px;margin-bottom:14px;font-weight:600}
.msg.ok{background:#CCFBF1;color:var(--teal)}.msg.e{background:#FEE2E2;color:var(--red)}
.gate{max-width:380px;margin:40px auto}
.pf label{display:block;font-size:14px;font-weight:600;margin:12px 0 6px}
`;

export default function PayflowPosAdmin() {
  const [view, setView] = useState<View>("pos");
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [businesses, setBusinesses] = useState<PlatformBusiness[]>([]);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [msg, setMsg] = useState<{ t: "ok" | "e"; text: string } | null>(null);
  const [loading, setLoading] = useState(true);

  /* shift */
  const [shift, setShift] = useState<Shift | null>(null);
  const [cashier, setCashier] = useState("Demo User");
  const [float, setFloat] = useState("0.00");
  const [gateErr, setGateErr] = useState("");
  const [closing, setClosing] = useState(false);
  const [closingCash, setClosingCash] = useState("");

  /* checkout */
  const [cart, setCart] = useState<{ id: string; qty: number }[]>([]);
  const [query, setQuery] = useState("");
  const [payOpen, setPayOpen] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [attemptKey, setAttemptKey] = useState(newIdempotencyKey());
  const [submitting, setSubmitting] = useState(false);
  const [payErr, setPayErr] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  /* detail + reason */
  const [detail, setDetail] = useState<Sale | null>(null);
  const [reasoning, setReasoning] = useState<Reasoning>(null);
  const [reason, setReason] = useState("");
  const [reasonErr, setReasonErr] = useState("");
  const [acting, setActing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [p, s, b, a] = await Promise.all([
        api.listProducts(BUSINESS_ID), api.listSales(BUSINESS_ID), api.listBusinesses(), api.listAudit(),
      ]);
      setProducts(p); setSales(s); setBusinesses(b); setAudit(a);
    } catch {
      setMsg({ t: "e", text: "Could not load data. Check your connection and try again." });
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const byId = (id: string) => products.find((p) => p.id === id);
  const totalN = useMemo(
    () => cart.reduce((s, l) => s + toNgwee(byId(l.id)?.unit_price ?? "0") * l.qty, 0),
    [cart, products] // eslint-disable-line
  );
  const total = fromNgwee(totalN);
  const shown = products.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()));
  const todayN = sales.filter((s) => s.status === "completed").reduce((a, s) => a + toNgwee(s.total), 0);

  const stockBadge = (p: Product) =>
    p.quantity_on_hand === 0 ? <span className="badge out">Out of stock</span>
    : p.quantity_on_hand <= p.reorder_level ? <span className="badge low">Low: {p.quantity_on_hand} left</span>
    : <span className="badge ok">{p.quantity_on_hand} in stock</span>;

  /* ---- shift ---- */
  const openShift = async () => {
    setGateErr("");
    if (cashier.trim().length < 2) return setGateErr("Enter the cashier name.");
    if (!/^\d+(\.\d{1,2})?$/.test(float)) return setGateErr("Enter the opening float as an amount, for example 200.00.");
    try { setShift(await api.openShift(BUSINESS_ID, { store_id: STORE_ID, cashier: cashier.trim(), opening_float: Number(float).toFixed(2) })); }
    catch (e) { setGateErr(e instanceof ApiError ? e.message : "Could not open the shift. Try again."); }
  };
  const closeShift = async () => {
    if (!shift) return;
    if (!/^\d+(\.\d{1,2})?$/.test(closingCash)) return setGateErr("Enter the counted cash as an amount.");
    await api.closeShift(BUSINESS_ID, shift.id, Number(closingCash).toFixed(2));
    setShift(null); setCart([]); setClosing(false); setClosingCash(""); setGateErr("");
    setMsg({ t: "ok", text: "Shift closed." });
  };

  /* ---- cart ---- */
  const add = (p: Product) =>
    setCart((c) => {
      const ex = c.find((l) => l.id === p.id);
      if (ex) return c.map((l) => (l.id === p.id ? { ...l, qty: Math.min(l.qty + 1, p.quantity_on_hand) } : l));
      return [...c, { id: p.id, qty: 1 }];
    });
  const setQty = (id: string, d: number) =>
    setCart((c) => c.flatMap((l) => {
      if (l.id !== id) return [l];
      const q = Math.min(l.qty + d, byId(id)?.quantity_on_hand ?? 0);
      return q <= 0 ? [] : [{ ...l, qty: q }];
    }));

  /* ---- checkout: server prices and guards stock; key reused on network retry ---- */
  const confirmPayment = async () => {
    if (submitting || !shift || cart.length === 0) return;
    setSubmitting(true); setPayErr("");
    try {
      const res = await api.checkout(BUSINESS_ID, {
        store_id: STORE_ID, shift_id: shift.id, customer_id: null,
        lines: cart.map((l) => ({ product_id: l.id, quantity: l.qty })),
        payment: { method, amount: total, simulated: true },
      }, attemptKey);
      setReceipt(res.receipt); setCart([]); setPayOpen(false);
      setAttemptKey(newIdempotencyKey()); // new key only after success
      await load();
    } catch (e) {
      if (e instanceof ApiError) {
        setPayErr(e.message);
        if (e.code === "insufficient_stock") { setAttemptKey(newIdempotencyKey()); await load(); }
      } else {
        setPayErr("Network problem. Press Record demo payment again. It will not charge twice.");
      }
    } finally { setSubmitting(false); }
  };

  /* ---- void / refund / suspend / reactivate ---- */
  const closeReason = () => { setReasoning(null); setReason(""); setReasonErr(""); };
  const confirmReason = async () => {
    if (!reasoning || acting) return;
    if (reason.trim().length < 3) return setReasonErr("Enter a reason (at least 3 characters).");
    setActing(true);
    try {
      if ("sale" in reasoning) {
        const done = reasoning.kind === "void" ? "voided" : "refunded";
        if (reasoning.kind === "void") await api.voidSale(BUSINESS_ID, reasoning.sale.id, reason);
        else await api.refundSale(BUSINESS_ID, reasoning.sale.id, reason);
        setMsg({ t: "ok", text: `Sale ${reasoning.sale.receipt_no} ${done}. Stock restored.` });
      } else if (reasoning.kind === "suspend") {
        await api.suspendBusiness(reasoning.biz.id, reason); setMsg({ t: "ok", text: `${reasoning.biz.name} suspended.` });
      } else {
        await api.reactivateBusiness(reasoning.biz.id, reason); setMsg({ t: "ok", text: `${reasoning.biz.name} reactivated.` });
      }
      closeReason(); setDetail(null); await load();
    } catch (e) {
      setReasonErr(e instanceof ApiError ? (e.fields.reason || e.message) : "Could not save. Try again.");
    } finally { setActing(false); }
  };

  const reasonTitle = !reasoning ? ""
    : "sale" in reasoning
      ? `${reasoning.kind === "void" ? "Void" : "Refund"} sale ${reasoning.sale.receipt_no}?`
      : `${reasoning.kind === "suspend" ? "Suspend" : "Reactivate"} ${reasoning.biz.name}?`;
  const reasonBtn = !reasoning ? "" :
    reasoning.kind === "void" ? "Void sale" : reasoning.kind === "refund" ? "Refund sale"
    : reasoning.kind === "suspend" ? "Suspend business" : "Reactivate business";

  const title = view === "pos" ? "Point of Sale" : view === "sales" ? "Sales history" : "Platform admin";
  const posBlocked = view === "pos" && !shift;

  return (
    <div className="pf">
      <style>{css}</style>

      <nav className="side" aria-label="Main">
        <div className="brand">payflow</div>
        <div className="grp">Store</div>
        <button aria-current={view === "pos" ? "page" : undefined} onClick={() => setView("pos")}>Point of Sale</button>
        <button aria-current={view === "sales" ? "page" : undefined} onClick={() => setView("sales")}>Sales history</button>
        <div className="grp">Payflow</div>
        <button aria-current={view === "admin" ? "page" : undefined} onClick={() => setView("admin")}>Platform admin</button>
      </nav>

      <div className="main">
        <header className="bar">
          <h1>payflow / {title}</h1>
          <div className="sp">
            {shift ? (
              <>
                <span>Cashier: {shift.cashier} · Shift open</span>
                <button className="btn ghost sm" onClick={() => setClosing(true)}>Close shift</button>
              </>
            ) : <span>No shift open</span>}
          </div>
        </header>
        <div className="banner">Prototype: demo data and simulated payments. No real payment provider is connected.</div>

        <main className="wrap">
          {msg && <div className={`msg ${msg.t}`} role="status">{msg.text}</div>}
          {loading && <p className="empty">Loading...</p>}

          {/* ---------- Cashier gate ---------- */}
          {posBlocked && !loading && (
            <section className="card gate" aria-label="Open shift">
              <h2>Open your shift</h2>
              <p className="empty" style={{ marginTop: 0 }}>Sign in as a cashier to start selling. Demo sign-in: no password.</p>
              <label htmlFor="c">Cashier name</label>
              <input id="c" value={cashier} onChange={(e) => setCashier(e.target.value)} />
              <label htmlFor="f">Opening float (K)</label>
              <input id="f" inputMode="decimal" value={float} onChange={(e) => setFloat(e.target.value)} />
              {gateErr && <div className="err" role="alert">{gateErr}</div>}
              <button className="btn full" style={{ marginTop: 16 }} onClick={openShift}>Open shift</button>
            </section>
          )}

          {/* ---------- POS ---------- */}
          {view === "pos" && shift && !loading && (
            <div className="pos">
              <section className="card" aria-label="Products">
                <h2>Products</h2>
                <input type="search" placeholder="Search product or scan barcode..." value={query}
                  onChange={(e) => setQuery(e.target.value)} aria-label="Search products" />
                <div className="grid">
                  {shown.map((p) => (
                    <button key={p.id} className="prod" disabled={p.quantity_on_hand === 0} onClick={() => add(p)}>
                      <b>{p.name}</b>
                      <span className="pr">{formatK(p.unit_price)}</span>
                      {stockBadge(p)}
                    </button>
                  ))}
                </div>
                {shown.length === 0 && <p className="empty">No product matches “{query}”. Check the spelling or clear the search.</p>}
              </section>

              <aside className="card" aria-label="Current sale">
                <h2>Current sale</h2>
                {cart.length === 0 && <p className="empty">The cart is empty. Select a product to start a sale.</p>}
                {cart.map((l) => {
                  const p = byId(l.id); if (!p) return null;
                  return (
                    <div className="line" key={l.id}>
                      <div className="n">{p.name}<div style={{ color: "#64748B", fontSize: 13 }}>{formatK(p.unit_price)} each</div></div>
                      <div className="qty">
                        <button aria-label={`Decrease ${p.name}`} onClick={() => setQty(p.id, -1)}>−</button>
                        <span aria-live="polite">{l.qty}</span>
                        <button aria-label={`Increase ${p.name}`} disabled={l.qty >= p.quantity_on_hand} onClick={() => setQty(p.id, 1)}>+</button>
                      </div>
                      <b>{formatK(fromNgwee(toNgwee(p.unit_price) * l.qty))}</b>
                    </div>
                  );
                })}
                <div className="total"><span>Total</span><span>{formatK(total)}</span></div>
                <button className="btn full" disabled={cart.length === 0} onClick={() => { setPayErr(""); setPayOpen(true); }}>
                  Charge {formatK(total)}
                </button>
                {cart.length > 0 && <button className="btn ghost full" style={{ marginTop: 8, fontSize: 14 }} onClick={() => setCart([])}>Clear sale</button>}
              </aside>
            </div>
          )}

          {/* ---------- Sales history ---------- */}
          {view === "sales" && !loading && (
            <section className="card">
              <h2>Today’s sales: {formatK(fromNgwee(todayN))}</h2>
              {sales.length === 0 ? (
                <p className="empty">No sales yet. Complete a checkout in Point of Sale and it will appear here.</p>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table>
                    <thead><tr><th>Receipt</th><th>Date/time</th><th>Method</th><th>Status</th><th>Total</th></tr></thead>
                    <tbody>
                      {sales.map((s) => (
                        <tr key={s.id} className="click" tabIndex={0} onClick={() => setDetail(s)}
                          onKeyDown={(e) => e.key === "Enter" && setDetail(s)}>
                          <td>{s.receipt_no}</td><td>{fmtDate(s.created_at)}</td><td>{methodLabel(s.payment_method)}</td>
                          <td><span className={`badge ${s.status === "completed" ? "ok" : "out"}`}>{s.status === "completed" ? "Paid (demo)" : s.status === "voided" ? "Voided" : "Refunded"}</span></td>
                          <td>{formatK(s.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="empty">Select a sale to see its details.</p>
            </section>
          )}

          {/* ---------- Platform admin ---------- */}
          {view === "admin" && !loading && (
            <div className="stack">
              <div className="cards">
                <div className="stat"><div>Businesses</div><div className="v">{businesses.length}</div></div>
                <div className="stat"><div>Active</div><div className="v" style={{ color: "var(--teal)" }}>{businesses.filter((b) => b.status === "active").length}</div></div>
                <div className="stat"><div>Suspended</div><div className="v" style={{ color: "var(--red)" }}>{businesses.filter((b) => b.status === "suspended").length}</div></div>
              </div>
              <section className="card">
                <h2>Businesses</h2>
                <div style={{ overflowX: "auto" }}>
                  <table>
                    <thead><tr><th>Business</th><th>Status</th><th>Reason</th><th></th></tr></thead>
                    <tbody>
                      {businesses.map((b) => (
                        <tr key={b.id}>
                          <td>{b.name}</td>
                          <td><span className={`badge ${b.status === "active" ? "ok" : "out"}`}>{b.status === "active" ? "Active" : "Suspended"}</span></td>
                          <td>{b.suspended_reason ?? "-"}</td>
                          <td>
                            <button className={`btn sm ${b.status === "active" ? "danger" : "teal"}`}
                              onClick={() => setReasoning({ kind: b.status === "active" ? "suspend" : "reactivate", biz: b })}>
                              {b.status === "active" ? "Suspend" : "Reactivate"}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="empty">Platform admins see business status only, never business transactions.</p>
              </section>
              <AuditTable audit={audit} />
            </div>
          )}
        </main>
      </div>

      {/* ---------- Payment ---------- */}
      {payOpen && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Record payment">
          <div className="modal">
            <h3>Record demo payment</h3>
            <p className="empty" style={{ marginTop: 0 }}>No real payment is processed. Check quantity and total before recording.</p>
            {cart.map((l) => { const p = byId(l.id); return p && (
              <div key={l.id} style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
                <span>{p.name} × {l.qty}</span><span>{formatK(fromNgwee(toNgwee(p.unit_price) * l.qty))}</span>
              </div>); })}
            <div className="total"><span>Total</span><span>{formatK(total)}</span></div>
            <label htmlFor="m">Payment method</label>
            <select id="m" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              <option value="cash">Cash</option>
              <option value="mobile_money">Mobile money (simulated)</option>
              <option value="card">Card (simulated)</option>
            </select>
            {payErr && <div className="err" role="alert">{payErr}</div>}
            <div className="row">
              <button className="btn ghost" onClick={() => setPayOpen(false)}>Cancel</button>
              <button className="btn teal" disabled={submitting} onClick={confirmPayment}>{submitting ? "Recording..." : "Record demo payment"}</button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- Receipt ---------- */}
      {receipt && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Receipt">
          <div className="modal">
            <h3>Sale recorded</h3>
            <div className="rcpt">
              <div><b>{receipt.receipt_no}</b><span>{fmtDate(receipt.issued_at)}</span></div>
              {receipt.is_simulated && <div className="demo">DEMO PAYMENT</div>}
              {receipt.lines.map((l, i) => <div key={i}><span>{l.name} × {l.quantity}</span><span>{formatK(l.line_total)}</span></div>)}
              <div style={{ marginTop: 8 }}><b>TOTAL</b><b>{formatK(receipt.total)}</b></div>
              <div><span>Method</span><span>{methodLabel(receipt.payment_method)}</span></div>
              <div><span>Payment status</span><span>{receipt.payment_status === "completed" ? "Completed (demo)" : "Pending"}</span></div>
            </div>
            <div className="row"><button className="btn" onClick={() => setReceipt(null)}>New sale</button></div>
          </div>
        </div>
      )}

      {/* ---------- Transaction detail ---------- */}
      {detail && !reasoning && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Transaction detail">
          <div className="modal">
            <h3>Transaction {detail.receipt_no}</h3>
            <p className="empty" style={{ marginTop: 0 }}>{fmtDate(detail.created_at)} · {methodLabel(detail.payment_method)}</p>
            <span className={`badge ${detail.status === "completed" ? "ok" : "out"}`}>{detail.status === "completed" ? "Paid (demo)" : detail.status === "voided" ? "Voided" : "Refunded"}</span>
            <div className="rcpt">
              {detail.is_simulated && <div className="demo">DEMO PAYMENT</div>}
              {detail.lines.map((l, i) => (
                <div key={i}><span>{l.name} × {l.quantity} @ {formatK(l.unit_price)}</span><span>{formatK(l.line_total)}</span></div>
              ))}
              <div style={{ marginTop: 8 }}><b>TOTAL</b><b>{formatK(detail.total)}</b></div>
            </div>
            {detail.adjustment_reason && <p style={{ fontSize: 14 }}>Reason recorded: {detail.adjustment_reason}</p>}
            <p className="empty">Prototype: in the real system a manager approves voids and refunds.</p>
            <div className="row">
              <button className="btn ghost" onClick={() => setDetail(null)}>Close</button>
              {detail.status === "completed" && <>
                <button className="btn danger" onClick={() => setReasoning({ kind: "void", sale: detail })}>Void</button>
                <button className="btn danger" onClick={() => setReasoning({ kind: "refund", sale: detail })}>Refund</button>
              </>}
            </div>
          </div>
        </div>
      )}

      {/* ---------- Reason ---------- */}
      {reasoning && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Confirm action">
          <div className="modal">
            <h3>{reasonTitle}</h3>
            <p className="empty" style={{ marginTop: 0 }}>
              {"sale" in reasoning
                ? "The sale stays in history with your reason. Stock is returned by a reversing movement."
                : "This action is saved in the audit trail."}
            </p>
            <label htmlFor="r">Reason (required)</label>
            <textarea id="r" rows={3} value={reason} onChange={(e) => { setReason(e.target.value); setReasonErr(""); }} />
            {reasonErr && <div className="err" role="alert">{reasonErr}</div>}
            <div className="row">
              <button className="btn ghost" onClick={closeReason}>Cancel</button>
              <button className={`btn ${reasoning.kind === "reactivate" ? "teal" : "danger"}`} disabled={acting} onClick={confirmReason}>
                {acting ? "Saving..." : reasonBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- Close shift ---------- */}
      {closing && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Close shift">
          <div className="modal">
            <h3>Close shift</h3>
            <p className="empty" style={{ marginTop: 0 }}>Count the cash in the drawer and enter the amount.</p>
            <label htmlFor="cc">Counted cash (K)</label>
            <input id="cc" inputMode="decimal" value={closingCash} onChange={(e) => setClosingCash(e.target.value)} />
            {gateErr && <div className="err" role="alert">{gateErr}</div>}
            <div className="row">
              <button className="btn ghost" onClick={() => { setClosing(false); setGateErr(""); }}>Cancel</button>
              <button className="btn" onClick={closeShift}>Close shift</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AuditTable({ audit }: { audit: AuditEvent[] }) {
  return (
    <section className="card">
      <h2>Audit events</h2>
      {audit.length === 0 ? (
        <p className="empty">No events yet. Voids, refunds, suspensions and reactivations are recorded here.</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Reason</th></tr></thead>
            <tbody>
              {audit.map((a) => (
                <tr key={a.id}><td>{fmtDate(a.at)}</td><td>{a.actor}</td><td>{a.action.replace(/_/g, " ")}</td><td>{a.entity_type} {a.entity_id}</td><td>{a.reason}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

import { useState } from "react";

/* ============================================================
   AuthScreens.tsx
   Login + Sign up (account -> verify -> business & store setup)
   Contract: POST /auth/register, /auth/login, POST /businesses, POST /businesses/{id}/stores
   USE_MOCK = true runs fully in the browser. Set false to call Titus's API.
   ============================================================ */

const USE_MOCK = true;
const API_BASE = "http://localhost:8000";

type ApiErr = { code: string; message: string; fields?: Record<string, string> };
type Tokens = { access_token: string; refresh_token: string };
export type Session = { tokens: Tokens; fullName: string; businessId?: string; storeId?: string };

const delay = (ms = 300) => new Promise((r) => setTimeout(r, ms));
const fail = (code: string, message: string, fields: Record<string, string> = {}): never => {
  throw { code, message, fields } as ApiErr;
};

/* ---------- API (mock + real) ---------- */
const mockUsers = new Map<string, { password: string; fullName: string }>();

async function post<T>(path: string, body: unknown, token?: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw (await res.json().catch(() => ({ code: "unknown", message: "Request failed" }))) as ApiErr;
  return res.json();
}

const api = {
  async register(d: { full_name: string; email: string; password: string }): Promise<Tokens> {
    if (!USE_MOCK) return post("/auth/register", d);
    await delay();
    const email = d.email.toLowerCase();
    if (mockUsers.has(email)) fail("validation_error", "An account with this email already exists.", { email: "Already registered. Log in instead." });
    mockUsers.set(email, { password: d.password, fullName: d.full_name });
    return { access_token: "mock-access", refresh_token: "mock-refresh" };
  },
  async login(d: { email: string; password: string }): Promise<Tokens & { full_name: string }> {
    if (!USE_MOCK) return post("/auth/login", d);
    await delay();
    const u = mockUsers.get(d.email.toLowerCase());
    if (!u || u.password !== d.password) fail("forbidden", "Email or password is incorrect.");
    return { access_token: "mock-access", refresh_token: "mock-refresh", full_name: u!.fullName };
  },
  async createBusiness(d: { name: string; currency: string }, token: string): Promise<{ id: string }> {
    if (!USE_MOCK) return post("/businesses", d, token);
    await delay();
    return { id: "b-demo" };
  },
  async createStore(businessId: string, d: { name: string; address: string }, token: string): Promise<{ id: string }> {
    if (!USE_MOCK) return post(`/businesses/${businessId}/stores`, d, token);
    await delay();
    return { id: "s-demo" };
  },
};

/* ---------- Styles (tokens from the team colour system) ---------- */
const css = `
.au{--navy:#14213D;--blue:#2563EB;--teal:#0F766E;--amber:#F59E0B;--bg:#F4F7FB;--line:#E2E8F0;--ink:#172033;--red:#B91C1C;
font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:var(--bg);min-height:100vh;display:grid;grid-template-columns:minmax(300px,5fr) 7fr}
.au *{box-sizing:border-box}
.au-side{background:var(--navy);color:#fff;padding:48px;display:flex;flex-direction:column;justify-content:space-between}
.au-brand{font-size:26px;font-weight:700;letter-spacing:-.02em}
.au-side h1{font-size:32px;line-height:1.2;margin:0 0 12px;max-width:16ch}
.au-side p{color:#cbd5e1;max-width:36ch;line-height:1.5;margin:0}
.au-note{font-size:13px;color:#94A3B8}
.au-main{display:grid;place-items:center;padding:32px}
.au-card{width:100%;max-width:420px}
.au-card h2{font-size:24px;margin:0 0 6px}
.au-sub{color:#475569;margin:0 0 20px;font-size:15px}
.au label{display:block;font-size:14px;font-weight:600;margin:14px 0 6px}
.au input,.au select{width:100%;padding:11px 12px;border:1px solid var(--line);border-radius:8px;font:inherit;background:#fff}
.au input[aria-invalid=true]{border-color:var(--red)}
.au :focus-visible{outline:3px solid var(--blue);outline-offset:2px}
.au .hint{font-size:13px;color:#64748B;margin-top:4px}
.au .err{font-size:13px;color:var(--red);margin-top:4px}
.au .banner{padding:10px 12px;border-radius:8px;font-size:14px;margin-bottom:14px}
.au .banner.e{background:#FEE2E2;color:var(--red)}
.au .banner.w{background:#FEF3C7;color:#78350F}
.au .banner.ok{background:#CCFBF1;color:var(--teal)}
.au button{font:inherit;cursor:pointer}
.au .btn{width:100%;margin-top:20px;border:0;border-radius:10px;padding:13px;font-weight:600;font-size:16px;background:var(--blue);color:#fff}
.au .btn:disabled{background:#94A3B8;cursor:not-allowed}
.au .btn.teal{background:var(--teal)}
.au .btn.ghost{background:#fff;color:var(--ink);border:1px solid var(--line)}
.au .link{background:none;border:0;color:var(--blue);font-weight:600;padding:0}
.au .pw{position:relative}
.au .pw button{position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:0;color:var(--blue);font-size:13px;font-weight:600}
.au .steps{display:flex;gap:8px;margin-bottom:22px}
.au .steps span{flex:1;height:4px;border-radius:2px;background:var(--line)}
.au .steps span.on{background:var(--blue)}
.au .foot{margin-top:18px;font-size:14px;text-align:center;color:#475569}
@media(max-width:820px){.au{grid-template-columns:1fr}.au-side{padding:24px;gap:16px}.au-side h1{font-size:24px}}
`;

type Screen = "login" | "signup" | "verify" | "business" | "done";
const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

export default function AuthScreens({ onAuthenticated }: { onAuthenticated?: (s: Session) => void }) {
  const [screen, setScreen] = useState<Screen>("login");
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState("");
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [showPw, setShowPw] = useState(false);

  const [f, setF] = useState({
    fullName: "", email: "", password: "", confirm: "",
    businessName: "", currency: "ZMW", storeName: "", address: "",
  });
  const [session, setSession] = useState<Session | null>(null);
  const [verified, setVerified] = useState(false);

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setF({ ...f, [k]: e.target.value });
    setErrs((x) => ({ ...x, [k]: "" }));
  };
  const go = (s: Screen) => { setScreen(s); setErrs({}); setBanner(""); };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setBanner("");
    try { await fn(); }
    catch (e) {
      const err = e as ApiErr;
      if (err.fields && Object.keys(err.fields).length) setErrs(err.fields);
      setBanner(err.message ?? "Something went wrong. Check your connection and try again.");
    } finally { setBusy(false); }
  };

  /* ---- handlers ---- */
  const doLogin = () => {
    const x: Record<string, string> = {};
    if (!emailOk(f.email)) x.email = "Enter a valid email address.";
    if (!f.password) x.password = "Enter your password.";
    if (Object.keys(x).length) return setErrs(x);
    run(async () => {
      const r = await api.login({ email: f.email, password: f.password });
      const s: Session = { tokens: r, fullName: r.full_name };
      setSession(s); onAuthenticated?.(s); go("done");
    });
  };

  const doSignup = () => {
    const x: Record<string, string> = {};
    if (f.fullName.trim().length < 2) x.fullName = "Enter your full name.";
    if (!emailOk(f.email)) x.email = "Enter a valid email address.";
    if (f.password.length < 8) x.password = "Use at least 8 characters.";
    if (f.confirm !== f.password) x.confirm = "Passwords do not match.";
    if (Object.keys(x).length) return setErrs(x);
    run(async () => {
      const tokens = await api.register({ full_name: f.fullName.trim(), email: f.email, password: f.password });
      setSession({ tokens, fullName: f.fullName.trim() });
      go("verify");
    });
  };

  const doBusiness = () => {
    const x: Record<string, string> = {};
    if (f.businessName.trim().length < 2) x.businessName = "Enter your business name.";
    if (f.storeName.trim().length < 2) x.storeName = "Enter a name for your first store.";
    if (Object.keys(x).length) return setErrs(x);
    run(async () => {
      const t = session!.tokens.access_token;
      const b = await api.createBusiness({ name: f.businessName.trim(), currency: f.currency }, t);
      const s = await api.createStore(b.id, { name: f.storeName.trim(), address: f.address.trim() }, t);
      const done = { ...session!, businessId: b.id, storeId: s.id };
      setSession(done); onAuthenticated?.(done); go("done");
    });
  };

  const field = (id: keyof typeof f, label: string, type = "text", hint?: string, auto?: string) => (
    <>
      <label htmlFor={id}>{label}</label>
      <input id={id} type={type} value={f[id]} onChange={set(id)} aria-invalid={!!errs[id]}
        aria-describedby={errs[id] ? `${id}-e` : undefined} autoComplete={auto} />
      {hint && !errs[id] && <div className="hint">{hint}</div>}
      {errs[id] && <div className="err" id={`${id}-e`} role="alert">{errs[id]}</div>}
    </>
  );

  const pwField = (id: "password" | "confirm", label: string, auto: string, hint?: string) => (
    <>
      <label htmlFor={id}>{label}</label>
      <div className="pw">
        <input id={id} type={showPw ? "text" : "password"} value={f[id]} onChange={set(id)}
          aria-invalid={!!errs[id]} autoComplete={auto} style={{ paddingRight: 64 }} />
        <button type="button" onClick={() => setShowPw(!showPw)} aria-label={showPw ? "Hide password" : "Show password"}>
          {showPw ? "Hide" : "Show"}
        </button>
      </div>
      {hint && !errs[id] && <div className="hint">{hint}</div>}
      {errs[id] && <div className="err" role="alert">{errs[id]}</div>}
    </>
  );

  const stepBar = (n: number) => (
    <div className="steps" aria-label={`Step ${n} of 3`}>
      {[1, 2, 3].map((i) => <span key={i} className={i <= n ? "on" : ""} />)}
    </div>
  );

  return (
    <div className="au">
      <style>{css}</style>

      <aside className="au-side">
        <div className="au-brand">payflow</div>
        <div>
          <h1>Sell, track stock and see your day in one place.</h1>
          <p>A simple point of sale for shops in Zambia. Prices are shown in kwacha (K).</p>
        </div>
        <div className="au-note">Prototype build. Accounts and data are demo only.</div>
      </aside>

      <main className="au-main">
        <div className="au-card">
          {banner && <div className="banner e" role="alert">{banner}</div>}

          {screen === "login" && (
            <>
              <h2>Log in</h2>
              <p className="sub au-sub">Welcome back. Enter your details to open your workspace.</p>
              {field("email", "Email", "email", undefined, "email")}
              {pwField("password", "Password", "current-password")}
              <button className="btn" disabled={busy} onClick={doLogin}>{busy ? "Logging in..." : "Log in"}</button>
              <div className="foot">New to Payflow? <button className="link" onClick={() => go("signup")}>Create an account</button></div>
            </>
          )}

          {screen === "signup" && (
            <>
              {stepBar(1)}
              <h2>Create your account</h2>
              <p className="au-sub">You will be the owner of your business workspace.</p>
              {field("fullName", "Full name", "text", undefined, "name")}
              {field("email", "Email", "email", "We will send a verification link here.", "email")}
              {pwField("password", "Password", "new-password", "At least 8 characters.")}
              {pwField("confirm", "Confirm password", "new-password")}
              <button className="btn" disabled={busy} onClick={doSignup}>{busy ? "Creating account..." : "Create account"}</button>
              <div className="foot">Already have an account? <button className="link" onClick={() => go("login")}>Log in</button></div>
            </>
          )}

          {screen === "verify" && (
            <>
              {stepBar(2)}
              <h2>Verify your email</h2>
              <p className="au-sub">We sent a link to <b>{f.email}</b>. Open it to confirm your account.</p>
              <div className={`banner ${verified ? "ok" : "w"}`} role="status">
                {verified ? "Email verified." : "Status: not verified yet."}
              </div>
              {!verified && (
                <button className="btn ghost" onClick={() => setVerified(true)}>
                  Mark as verified (prototype only)
                </button>
              )}
              <button className="btn" disabled={!verified} onClick={() => go("business")}>Continue</button>
              <div className="foot">Wrong email? <button className="link" onClick={() => go("signup")}>Go back</button></div>
            </>
          )}

          {screen === "business" && (
            <>
              {stepBar(3)}
              <h2>Set up your business</h2>
              <p className="au-sub">Add your business and your first store. You can add more later.</p>
              {field("businessName", "Business name", "text", "For example: Empro Mini Market")}
              <label htmlFor="currency">Currency</label>
              <select id="currency" value={f.currency} onChange={set("currency")}>
                <option value="ZMW">Zambian kwacha (ZMW, K)</option>
              </select>
              {field("storeName", "First store name", "text", "For example: Main store")}
              {field("address", "Store address (optional)", "text", undefined, "street-address")}
              <button className="btn teal" disabled={busy} onClick={doBusiness}>{busy ? "Setting up..." : "Create workspace"}</button>
            </>
          )}

          {screen === "done" && (
            <>
              <h2>{session?.businessId ? "Your workspace is ready" : `Welcome back, ${session?.fullName?.split(" ")[0]}`}</h2>
              <p className="au-sub">
                {session?.businessId
                  ? `${f.businessName} is set up with ${f.currency} as the default currency.`
                  : "You are logged in."}
              </p>
              <div className="banner ok" role="status">Signed in. Your app can now route to the dashboard.</div>
              <button className="btn ghost" onClick={() => { setSession(null); setVerified(false); go("login"); }}>Log out</button>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

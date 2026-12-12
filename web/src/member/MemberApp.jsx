import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import QRCode from 'qrcode';
import { memberApi, memberSession, setMemberUnauthorizedHandler } from '../api.js';
import { useConfig } from '../util.jsx';
import { cardDataUrl, downloadCard } from '../cardRenderer.js';

// Customer-facing web app at /member — works in any phone browser (iPhone & Android)
// and can be added to the home screen. Payment happens in cash at the counter.

const POLL_MS = 5000;

export default function MemberApp() {
  const [auth, setAuth] = useState(() => memberSession.get());
  const navigate = useNavigate();
  const { clubName } = useConfig();

  useEffect(() => { document.title = clubName; }, [clubName]);
  useEffect(() => {
    setMemberUnauthorizedHandler(() => { memberSession.set(null); setAuth(null); });
  }, []);

  const signIn = (s) => { memberSession.set(s); setAuth(s); navigate('/member', { replace: true }); };
  const signOut = () => { memberSession.set(null); setAuth(null); navigate('/member/welcome', { replace: true }); };

  return (
    <div className="m-shell">
      <Routes>
        {/* Staff "Connect phone" QR lands here (works signed in or out) */}
        <Route path="link" element={<CodeSignIn onSignedIn={signIn} />} />
        {!auth ? (
          <>
            <Route path="welcome" element={<Welcome />} />
            <Route path="login" element={<AuthForm mode="login" onSignedIn={signIn} />} />
            <Route path="register" element={<AuthForm mode="register" onSignedIn={signIn} />} />
            <Route path="claim" element={<AuthForm mode="claim" onSignedIn={signIn} />} />
            <Route path="*" element={<Navigate to="/member/welcome" replace />} />
          </>
        ) : (
          <>
            <Route index element={<Tabs><Home /></Tabs>} />
            <Route path="history" element={<Tabs><History /></Tabs>} />
            <Route path="account" element={<Tabs><Account onSignOut={signOut} /></Tabs>} />
            <Route path="*" element={<Navigate to="/member" replace />} />
          </>
        )}
      </Routes>
    </div>
  );
}

// ------------------------------------------------------------------ helpers
function useMe() {
  const [me, setMe] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => memberApi('/api/me').then((d) => { setMe(d); setError(null); }, setError), []);
  return { me, error, load };
}

const fmtDate = (d, tz) => (d ? new Date(d).toLocaleDateString(undefined, { timeZone: tz, year: 'numeric', month: 'long', day: 'numeric' }) : '—');
const fmtTime = (d, tz) => (d ? new Date(d).toLocaleTimeString(undefined, { timeZone: tz, hour: 'numeric', minute: '2-digit' }) : '—');
const fmtMoney = (c, cur = 'usd') => new Intl.NumberFormat(undefined, { style: 'currency', currency: cur.toUpperCase() }).format(c / 100);

function Err({ error }) {
  return error ? <div className="m-error" role="alert">{error.message}</div> : null;
}

function Tabs({ children }) {
  return (
    <>
      <main className="m-main">{children}</main>
      <nav className="m-tabs">
        <NavLink to="/member" end><span>▦</span>My card</NavLink>
        <NavLink to="/member/history"><span>☕</span>History</NavLink>
        <NavLink to="/member/account"><span>◉</span>Account</NavLink>
      </nav>
    </>
  );
}

// ------------------------------------------------------------------ signed out
function Welcome() {
  const { clubName, priceCents, currency } = useConfig();
  const navigate = useNavigate();
  return (
    <div className="m-welcome">
      <div className="m-hero">
        <div className="m-logo">☕</div>
        <h1>{clubName}</h1>
        <p>One free coffee every day for six months — just {fmtMoney(priceCents, currency)}, paid once at the counter.</p>
      </div>
      <div className="m-actions">
        <button className="m-btn m-primary" onClick={() => navigate('/member/link')}>I have a code from staff</button>
        <button className="m-btn" onClick={() => navigate('/member/login')}>Sign in with email</button>
        <button className="m-btn" onClick={() => navigate('/member/register')}>Create account</button>
        <button className="m-btn" onClick={() => navigate('/member/claim')}>I registered at the counter</button>
      </div>
    </div>
  );
}

/**
 * Sign in with the staff's Connect-phone code. Scanning the staff QR opens /member/link#CODE and
 * signs in automatically; otherwise (e.g. the iPhone home-screen app) the member types the code.
 */
function CodeSignIn({ onSignedIn }) {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = useCallback(async (value) => {
    setBusy(true); setError(null);
    try {
      const r = await memberApi('/api/auth/member/link', { method: 'POST', body: { code: value } });
      // Show the "Add to Home Screen" tip again on this phone.
      try { localStorage.removeItem('cc_install_hint'); } catch { /* ignore */ }
      onSignedIn({ token: r.token, member: r.member });
    } catch (err) { setError(err); setBusy(false); }
  }, [onSignedIn]);

  // Code from the scanned QR (kept in the #fragment so it never reaches server logs); remove it from the address bar.
  const ran = useRef(false);
  useEffect(() => {
    const fromQr = decodeURIComponent(window.location.hash.slice(1));
    if (!fromQr || ran.current) return;
    ran.current = true;
    window.history.replaceState(null, '', window.location.pathname);
    setCode(fromQr);
    submit(fromQr);
  }, [submit]);

  return (
    <form className="m-main m-form" onSubmit={(e) => { e.preventDefault(); submit(code); }}>
      <button type="button" className="m-back" onClick={() => navigate('/member/welcome')}>‹ Back</button>
      <h1>Sign in with a code</h1>
      <p className="m-muted">Ask our staff to tap “Connect phone” — then scan their QR with your camera, or type the code shown under it.</p>
      <label>Code<input value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCD-EFGH"
        autoCapitalize="characters" autoComplete="one-time-code" required /></label>
      <Err error={error} />
      <button className="m-btn m-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}

const TITLES = { login: 'Sign in', register: 'Create account', claim: 'Set up your account' };

function AuthForm({ mode, onSignedIn }) {
  const [f, setF] = useState({ name: '', email: '', password: '', code: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const body = mode === 'register' ? { name: f.name, email: f.email, password: f.password }
        : mode === 'claim' ? { email: f.email, code: f.code, password: f.password }
          : { email: f.email, password: f.password };
      const r = await memberApi(`/api/auth/member/${mode}`, { method: 'POST', body });
      onSignedIn({ token: r.token, member: r.member });
    } catch (err) {
      setError(err);
      if (err.body?.error === 'claim_required') navigate('/member/claim');
    } finally { setBusy(false); }
  };

  return (
    <form className="m-main m-form" onSubmit={submit}>
      <button type="button" className="m-back" onClick={() => navigate('/member/welcome')}>‹ Back</button>
      <h1>{TITLES[mode]}</h1>
      {mode === 'claim' && <p className="m-muted">Use the email you gave at the restaurant and the activation code from our staff. Your membership is already linked.</p>}
      {mode === 'register' && <label>Name<input value={f.name} onChange={set('name')} autoComplete="name" required maxLength={100} /></label>}
      <label>Email<input type="email" value={f.email} onChange={set('email')} autoComplete="email" autoCapitalize="none" required /></label>
      {mode === 'claim' && <label>Activation code<input value={f.code} onChange={set('code')} placeholder="ABCD-EFGH" autoCapitalize="characters" required /></label>}
      <label>{mode === 'login' ? 'Password' : 'Choose a password (8+ characters)'}
        <input type="password" value={f.password} onChange={set('password')} minLength={mode === 'login' ? 1 : 8}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
      </label>
      <Err error={error} />
      <button className="m-btn m-primary" disabled={busy}>{busy ? 'Please wait…' : TITLES[mode]}</button>
      {mode === 'login' && <p className="m-muted m-center">Forgot your password? Ask our staff for an activation code, then use “I registered at the counter”.</p>}
    </form>
  );
}

// ------------------------------------------------------------------ signed in
function Home() {
  const { me, error, load } = useMe();
  const [qr, setQr] = useState('');
  const timer = useRef(null);

  // Refresh every few seconds while the page is visible, so "redeemed today" updates right after staff confirm.
  useEffect(() => {
    const start = () => { clearInterval(timer.current); load(); timer.current = setInterval(load, POLL_MS); };
    const stop = () => clearInterval(timer.current);
    const onVis = () => (document.visibilityState === 'visible' ? start() : stop());
    start();
    document.addEventListener('visibilitychange', onVis);
    return () => { stop(); document.removeEventListener('visibilitychange', onVis); };
  }, [load]);

  const qrValue = me?.card?.qr;
  useEffect(() => {
    if (qrValue) QRCode.toString(qrValue, { type: 'svg', errorCorrectionLevel: 'Q', margin: 1, color: { dark: '#2b1d14', light: '#ffffff' } }).then(setQr);
  }, [qrValue]);

  if (!me) return error ? <Err error={error} /> : <p className="m-muted">Loading…</p>;
  const tz = me.timezone;
  const active = me.state === 'active';
  const redeemed = Boolean(me.redeemedToday);

  return (
    <>
      {/* members registered with only a phone number have the phone as their name */}
      <h1>{/^[\d\s+()./-]*$/.test(me.member.name) ? 'Hi!' : `Hi, ${me.member.name.split(' ')[0]}`}</h1>
      <Err error={error} />
      <div className="m-card m-qr-card">
        <div className="m-qr" dangerouslySetInnerHTML={{ __html: qr }} />
        <div className="m-cardnum">{me.card.cardNumber}</div>
        <p className="m-muted m-center">Show this code at the counter. Your printed card works too.</p>
      </div>

      {active && (
        <div className={`m-card m-today ${redeemed ? 'done' : 'ready'}`}>
          <h2>{redeemed ? "Today's coffee: enjoyed ✓" : 'Free coffee available today ☕'}</h2>
          <p>{redeemed ? `Redeemed at ${fmtTime(me.redeemedToday.at, tz)}. See you tomorrow!` : 'Ask for your free coffee at the counter.'}</p>
        </div>
      )}

      <div className="m-card">
        <div className="m-label">Membership</div>
        {active ? (
          <>
            <p>Active until <b>{fmtDate(me.current.expiresAt, tz)}</b></p>
            {me.upcoming && <p className="m-muted">Renewed through {fmtDate(me.paidThrough, tz)}</p>}
          </>
        ) : (
          <p>
            {me.state === 'expired' ? `Expired on ${fmtDate(me.latest.expiresAt, tz)}.`
              : me.state === 'cancelled' ? 'Your membership was cancelled.'
                : me.state === 'upcoming' ? `Starts ${fmtDate(me.upcoming.startsAt, tz)}.`
                  : 'Not active yet.'}
          </p>
        )}
        <div className="m-pay">
          💵 {active ? 'To renew, pay' : 'To activate, pay'} <b>{fmtMoney(me.price.amountCents, me.price.currency)} cash</b> at the counter and show this screen.
          You get 6 months, one free coffee per day.
        </div>
      </div>
      <MyCard name={me.member.name} cardNumber={me.card.cardNumber} qr={me.card.qr} since={me.memberSince} timezone={tz} />
      <InstallHint />
    </>
  );
}

/** The Yard Burger membership card as an image the member can save or print. */
function MyCard({ name, cardNumber, qr, since, timezone }) {
  const [img, setImg] = useState('');
  useEffect(() => {
    cardDataUrl({ name, cardNumber, qr, since, timezone }).then(setImg, () => setImg(''));
  }, [name, cardNumber, qr, since, timezone]);
  if (!img) return null;
  return (
    <div className="m-card">
      <div className="m-label">My membership card</div>
      <img className="m-card-img" src={img} alt="My Yard Burger membership card" />
      <button className="m-btn" onClick={() => downloadCard({ name, cardNumber, qr, since, timezone })}>Download card</button>
      <p className="m-muted m-center">Save it to your photos, or print it — it works just like the code above.</p>
    </div>
  );
}

/** Tells customers how to put the site on their home screen like an app. */
function InstallHint() {
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone;
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('cc_install_hint') === 'hide'; } catch { return false; } });
  if (standalone || hidden) return null;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const hide = () => { try { localStorage.setItem('cc_install_hint', 'hide'); } catch { /* ignore */ } setHidden(true); };
  return (
    <div className="m-card m-install">
      <b>Add to your home screen</b>
      <p className="m-muted">{ios
        ? <>In Safari, tap the Share button (□↑), then “Add to Home Screen”.<br />
          Then open <b>Yard Burger</b> from your home screen. If it asks, tap <b>“I have a code from staff”</b> and
          type the same code — it works for 30 minutes.</>
        : 'In Chrome, tap the ⋮ menu, then “Add to Home screen” or “Install app”.'}</p>
      <button className="m-link" onClick={hide}>Got it</button>
    </div>
  );
}

function History() {
  const [items, setItems] = useState(null);
  const [tz, setTz] = useState(undefined);
  const [error, setError] = useState(null);
  useEffect(() => {
    Promise.all([memberApi('/api/me/redemptions'), memberApi('/api/me')])
      .then(([h, me]) => { setItems(h.redemptions); setTz(me.timezone); }, setError);
  }, []);
  return (
    <>
      <h1>Free coffees</h1>
      <Err error={error} />
      {items && <p className="m-muted">{items.length} redeemed</p>}
      {items?.length === 0 && <p className="m-muted">No free coffees yet — your first one is waiting!</p>}
      <ul className="m-list">
        {items?.map((r) => (
          <li key={r.id}>
            <span>{new Date(`${r.day}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</span>
            <span className="m-muted">{fmtTime(r.at, tz)} · {r.cardKind === 'app' ? 'Phone' : 'Card'}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

function Account({ onSignOut }) {
  const [me, setMe] = useState(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pw, setPw] = useState({ current: '', next: '' });
  const [msg, setMsg] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    memberApi('/api/me').then((r) => { setMe(r.member); setName(r.member.name); setPhone(r.member.phone || ''); }, setError);
  }, []);

  const act = async (key, fn, ok) => {
    setBusy(key); setError(null); setMsg(null);
    try { await fn(); if (ok) setMsg(ok); } catch (e) { setError(e); } finally { setBusy(null); }
  };

  return (
    <>
      <h1>Account</h1>
      {msg && <div className="m-ok">✓ {msg}</div>}
      <Err error={error} />
      <form className="m-card m-form" onSubmit={(e) => { e.preventDefault(); act('save', () => memberApi('/api/me', { method: 'PATCH', body: { name, phone: phone || null } }), 'Saved'); }}>
        <p className="m-muted">{me?.email}</p>
        <label>Name<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
        <label>Phone<input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
        <button className="m-btn" disabled={busy === 'save'}>Save</button>
      </form>
      {me?.email && <form className="m-card m-form" onSubmit={(e) => {
        e.preventDefault();
        act('pw', async () => { await memberApi('/api/me/password', { method: 'POST', body: { currentPassword: pw.current, newPassword: pw.next } }); setPw({ current: '', next: '' }); }, 'Password changed');
      }}>
        <label>Current password<input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required /></label>
        <label>New password<input type="password" autoComplete="new-password" minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required /></label>
        <button className="m-btn" disabled={busy === 'pw'}>Change password</button>
      </form>}
      <button className="m-btn" onClick={() => {
        if (window.confirm(me?.email ? 'Sign out of this phone?' : 'Sign out of this phone? To sign in again you will need a new code from our staff.')) onSignOut();
      }}>Sign out</button>
      <p className="m-muted m-center">To close your account, please ask our staff at the counter.</p>
    </>
  );
}

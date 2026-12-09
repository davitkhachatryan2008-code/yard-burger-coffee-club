import { useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import ConnectPhoneModal from '../ConnectPhoneModal.jsx';
import { useApi, useFormatters, useConfig, StateBadge, ErrorNote, METHOD_LABEL } from '../util.jsx';

export default function MemberDetail({ isAdmin }) {
  const { id } = useParams();
  const { data, error, reload, loading } = useApi(`/api/admin/members/${id}`);
  const [actionError, setActionError] = useState(null);
  const [modal, setModal] = useState(null);
  const [notice, setNotice] = useState(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const navigate = useNavigate();
  const fmt = useFormatters();
  const { priceCents } = useConfig();

  const run = async (fn, okMsg) => {
    setActionError(null);
    try { const r = await fn(); setModal(null); if (okMsg) setNotice(typeof okMsg === 'function' ? okMsg(r) : okMsg); reload(); return r; }
    catch (e) { setActionError(e); }
  };

  if (loading && !data) return <p className="muted">Loading…</p>;
  if (error) return <ErrorNote error={error} />;
  const { member, status, memberships, payments, cards, redemptions } = data;
  const activeCards = cards.filter((c) => c.status === 'active');
  const physical = activeCards.find((c) => c.kind === 'physical');
  const renewing = status.state === 'active' || status.upcoming;
  const off = Boolean(member.deactivatedAt);
  const deactivate = () => window.confirm(`Deactivate ${member.name}?\n\nAll their QR codes (phone and card) stop working right away and they are signed out of the app. You can reactivate later.`)
    && run(() => api(`/api/admin/members/${id}/deactivate`, { method: 'POST' }), 'Member deactivated. Their QR codes no longer work.');
  const reactivate = () => run(() => api(`/api/admin/members/${id}/reactivate`, { method: 'POST' }), 'Member reactivated — new QR codes were issued. Print a new card.');
  const remove = async () => {
    if (!window.confirm(`Delete ${member.name} permanently?\n\nTheir name, phone and email are erased and they disappear from the list. Past payments and free coffees stay in the history as \"Deleted member\". This cannot be undone.`)) return;
    if (await run(() => api(`/api/admin/members/${id}`, { method: 'DELETE' }))) navigate('/members');
  };

  return (
    <div>
      <p><Link to="/members" className="btn-link">← Members</Link></p>
      <div className="page-head">
        <div>
          <h1>{member.name} <StateBadge state={off ? 'deactivated' : status.state} /></h1>
          <p className="muted">{[member.email, member.phone].filter(Boolean).join(' · ') || 'No contact details'}
            {' · '}{member.hasAppAccount ? 'Uses the app' : 'No app account yet'}</p>
        </div>
        {off ? (
          <div className="row gap">
            {isAdmin && <button className="btn" onClick={reactivate}>Reactivate</button>}
            {isAdmin && <button className="btn btn-danger" onClick={remove}>🗑 Delete member</button>}
          </div>
        ) : (
        <div className="row gap">
          <button className="btn" onClick={() => setLinkOpen(true)}>📱 Connect phone</button>
          <button className="btn" onClick={() => setModal({ type: 'edit' })}>Edit</button>
          {isAdmin && <button className="btn btn-danger" onClick={deactivate}>Deactivate</button>}
          <button className="btn btn-primary" onClick={() => setModal({ type: 'pay' })}>
            {renewing ? 'Renew' : 'Record payment'} ({fmt.money(priceCents)})
          </button>
        </div>
        )}
      </div>

      {off && <div className="note note-error">This member is deactivated since {fmt.date(member.deactivatedAt)} — their QR codes do not work.{isAdmin ? ' You can reactivate or delete them.' : ' Ask an admin to reactivate.'}</div>}
      {notice && <div className="note note-ok" onClick={() => setNotice(null)}>{notice}</div>}
      <ErrorNote error={actionError} />

      <div className="grid-cards">
        <section className="card pad">
          <h3>Membership</h3>
          {status.current ? (
            <dl className="facts">
              <dt>Started</dt><dd>{fmt.dateTime(status.current.startsAt)}</dd>
              <dt>Expires</dt><dd><b>{fmt.dateTime(status.current.expiresAt)}</b></dd>
              {status.upcoming && <><dt>Renewed</dt><dd>paid through {fmt.date(status.paidThrough)}</dd></>}
              <dt>Today</dt><dd>{status.redeemedToday ? `Redeemed at ${fmt.time(status.redeemedToday.at)} (${status.redeemedToday.staffName})` : 'Free coffee available'}</dd>
            </dl>
          ) : status.latest ? (
            <p className="muted">{status.state === 'cancelled' ? 'Cancelled' : status.state === 'upcoming' ? 'Starts' : 'Expired'} {fmt.date(status.state === 'upcoming' ? status.upcoming.startsAt : status.latest.expiresAt)}.</p>
          ) : <p className="muted">No membership yet.</p>}
        </section>

        <section className="card pad">
          <h3>QR codes</h3>
          <ul className="list">
            {activeCards.map((c) => (
              <li key={c.id}>
                <div><b>{c.kind === 'app' ? 'App QR' : 'Physical card'}</b> <span className="muted">#{c.cardNumber}</span>
                  {c.kind === 'physical' && <div className="muted small">{c.printedAt ? `Printed ${fmt.date(c.printedAt)}` : 'Not printed yet'}</div>}
                </div>
                <div className="row gap-s">
                  <a className="btn btn-s" href={`/cards/${c.id}/print`} target="_blank" rel="noreferrer">{c.kind === 'physical' ? 'Print' : 'Card image'}</a>
                  <button className="btn btn-s" onClick={() => setModal({ type: 'replace', kind: c.kind })}>Replace</button>
                  <button className="btn btn-s btn-danger" onClick={() => setModal({ type: 'revoke', card: c })}>Deactivate</button>
                </div>
              </li>
            ))}
            {!physical && !off && <li><span className="muted">No active physical card</span>
              <button className="btn btn-s" onClick={() => run(() => api(`/api/admin/members/${id}/cards`, { method: 'POST', body: { kind: 'physical', reason: 'new card' } }), 'New card issued — print it from the list.')}>Issue card</button></li>}
          </ul>
          {member.email && !member.hasAppAccount && !off && (
            <button className="btn-link" onClick={() => run(() => api(`/api/admin/members/${id}/activation-code`, { method: 'POST' }),
              (r) => `App activation code: ${r.activationCode.code} (valid until ${fmt.date(r.activationCode.expiresAt)})`)}>Generate app activation code</button>
          )}
        </section>
      </div>

      <section className="card">
        <h3 className="pad-x">Memberships</h3>
        <table className="table">
          <thead><tr><th>Period</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {memberships.map((m) => (
              <tr key={m.id}>
                <td>{m.startsAt ? `${fmt.date(m.startsAt)} → ${fmt.date(m.expiresAt)}` : '—'}
                  {m.cancelReason && <div className="muted small">Cancelled: {m.cancelReason}</div>}</td>
                <td><StateBadge state={m.state} /></td>
                <td className="right">
                  {isAdmin && m.status === 'active' && m.state !== 'expired' && (<>
                    <button className="btn btn-s" onClick={() => setModal({ type: 'expiry', ms: m })}>Change expiry</button>{' '}
                    <button className="btn btn-s btn-danger" onClick={() => setModal({ type: 'cancel', ms: m })}>Cancel</button>
                  </>)}
                </td>
              </tr>
            ))}
            {!memberships.length && <tr><td colSpan={3} className="muted">None</td></tr>}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h3 className="pad-x">Payments</h3>
        <table className="table">
          <thead><tr><th>Date</th><th>Amount</th><th>Method</th><th className="hide-sm">Recorded by</th><th>Status</th></tr></thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id}><td>{fmt.dateTime(p.createdAt)}</td><td>{fmt.money(p.amountCents, p.currency)}</td>
                <td>{METHOD_LABEL[p.method]}{p.reference && <div className="muted small">{p.reference}</div>}</td>
                <td className="hide-sm">{p.recordedBy || 'Online'}</td><td>{p.status}</td></tr>
            ))}
            {!payments.length && <tr><td colSpan={5} className="muted">None</td></tr>}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h3 className="pad-x">Free coffee history</h3>
        <table className="table">
          <thead><tr><th>Day</th><th>Time</th><th>Card</th><th className="hide-sm">Staff</th><th></th></tr></thead>
          <tbody>
            {redemptions.map((r) => (
              <tr key={r.id} className={r.voidedAt ? 'voided' : ''}>
                <td>{fmt.day(r.day)}</td><td>{fmt.time(r.at)}</td><td>{r.cardKind === 'app' ? 'App' : 'Card'}</td>
                <td className="hide-sm">{r.staffName}</td>
                <td className="right">{r.voidedAt ? <span className="muted small">Voided: {r.voidReason}</span>
                  : isAdmin && <button className="btn btn-s" onClick={() => setModal({ type: 'void', r })}>Void</button>}</td>
              </tr>
            ))}
            {!redemptions.length && <tr><td colSpan={5} className="muted">No redemptions yet</td></tr>}
          </tbody>
        </table>
      </section>

      {modal && <ActionModal modal={modal} member={member} onClose={() => { setModal(null); setActionError(null); }} error={actionError}
        run={run} id={id} priceCents={priceCents} fmt={fmt} renewing={renewing} />}
      {linkOpen && <ConnectPhoneModal endpoint={`/api/admin/members/${id}/phone-link`} linkPath="/member/link"
        title={`Connect ${member.name}'s phone`} onClose={() => { setLinkOpen(false); reload(); }}
        steps={<>
          <li>Ask the customer to open their phone <b>camera</b> and point it at this code.</li>
          <li>They tap the link that appears — their Coffee Club opens, already signed in.</li>
          <li>They follow the on-screen tip to <b>Add to Home Screen</b>.</li>
        </>} />}
    </div>
  );
}

function ActionModal({ modal, member, onClose, run, id, priceCents, fmt, renewing, error }) {
  const [v, setV] = useState({
    method: 'cash', reference: '', reason: '', refund: false,
    name: member.name, email: member.email || '', phone: member.phone || '', notes: member.notes || '',
    expiresAt: modal.ms?.expiresAt ? toLocalInput(modal.ms.expiresAt) : '',
  });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setV({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    const c = CONFIG[modal.type];
    await run(() => api(c.path(id, modal), { method: c.method || 'POST', body: c.body(v, priceCents) }), c.ok);
    setBusy(false);
  };
  const CONFIG = {
    pay: { title: renewing ? 'Renew membership' : 'Record payment & activate', path: (id) => `/api/admin/members/${id}/payments`,
      body: (v, p) => ({ method: v.method, amountCents: p, reference: v.reference || undefined }), ok: 'Payment recorded — membership active.' },
    edit: { title: 'Edit member', method: 'PATCH', path: (id) => `/api/admin/members/${id}`,
      body: (v) => ({ name: v.name, email: v.email || null, phone: v.phone || null, notes: v.notes || null }), ok: 'Saved.' },
    replace: { title: `Replace ${modal.kind === 'app' ? 'app QR' : 'physical card'}`, path: (id) => `/api/admin/members/${id}/cards`,
      body: (v) => ({ kind: modal.kind, reason: v.reason || 'lost' }), ok: 'Replaced. The old QR code no longer works.' },
    revoke: { title: 'Deactivate QR code', path: (_, m) => `/api/admin/cards/${m.card?.id}/revoke`, body: (v) => ({ reason: v.reason }), ok: 'Deactivated.' },
    cancel: { title: 'Cancel membership', path: (_, m) => `/api/admin/memberships/${m.ms?.id}/cancel`, body: (v) => ({ reason: v.reason, refund: v.refund }), ok: 'Membership cancelled.' },
    expiry: { title: 'Change expiry date', method: 'PATCH', path: (_, m) => `/api/admin/memberships/${m.ms?.id}`,
      body: (v) => ({ expiresAt: new Date(v.expiresAt).toISOString(), reason: v.reason }), ok: 'Expiry updated.' },
    void: { title: 'Void redemption', path: (_, m) => `/api/admin/redemptions/${m.r?.id}/void`, body: (v) => ({ reason: v.reason }), ok: 'Voided — the member can redeem again that day.' },
  };
  const t = modal.type;
  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal card pad form" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>{CONFIG[t].title}</h2>
        {t === 'pay' && (<>
          <p>Charge <b>{fmt.money(priceCents)}</b>. {renewing ? 'The new 6 months start when the current membership ends.' : 'The 6-month membership starts immediately.'}</p>
          <label>Method<select value={v.method} onChange={set('method')}><option value="cash">Cash</option><option value="card_terminal">Card terminal</option><option value="other">Other</option></select></label>
          <label>Receipt / reference<input value={v.reference} onChange={set('reference')} /></label>
        </>)}
        {t === 'edit' && (<>
          <label>Name<input value={v.name} onChange={set('name')} required /></label>
          <label>Email<input type="email" value={v.email} onChange={set('email')} /></label>
          <label>Phone<input value={v.phone} onChange={set('phone')} /></label>
          <label>Notes<textarea rows={2} value={v.notes} onChange={set('notes')} /></label>
        </>)}
        {t === 'replace' && <p>The current {modal.kind === 'app' ? 'app QR code' : 'card'} will stop working immediately and a new one is issued.
          {modal.kind === 'app' ? ' The member sees the new code next time they open the app.' : ' Print the new card afterwards.'}</p>}
        {t === 'expiry' && <label>New expiry<input type="datetime-local" value={v.expiresAt} onChange={set('expiresAt')} required /></label>}
        {t === 'void' && <p>Voiding lets the member claim another free coffee on {fmt.day(modal.r.day)}.</p>}
        {t === 'cancel' && <label className="check"><input type="checkbox" checked={v.refund} onChange={set('refund')} /> Mark payment as refunded</label>}
        {['replace', 'revoke', 'cancel', 'expiry', 'void'].includes(t) && (
          <label>Reason{t !== 'replace' && ' *'}<input value={v.reason} onChange={set('reason')} required={t !== 'replace'} placeholder={t === 'replace' ? 'lost' : ''} /></label>
        )}
        <ErrorNote error={error} />
        <div className="row gap right">
          <button type="button" className="btn" onClick={onClose}>Close</button>
          <button className={`btn ${['cancel', 'revoke', 'void'].includes(t) ? 'btn-danger' : 'btn-primary'}`} disabled={busy}>{busy ? 'Working…' : 'Confirm'}</button>
        </div>
      </form>
    </div>
  );
}

function toLocalInput(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

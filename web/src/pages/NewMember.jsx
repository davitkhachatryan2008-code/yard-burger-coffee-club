import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useConfig, useFormatters, ErrorNote } from '../util.jsx';

export default function NewMember() {
  const { priceCents } = useConfig();
  const fmt = useFormatters();
  const [form, setForm] = useState({ name: '', email: '', phone: '', notes: '', paid: true, method: 'cash', reference: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      setDone(await api('/api/admin/members', {
        method: 'POST',
        body: {
          name: form.name.trim() || undefined, email: form.email || undefined, phone: form.phone, notes: form.notes || undefined,
          payment: form.paid ? { method: form.method, amountCents: priceCents, reference: form.reference || undefined } : undefined,
        },
      }));
    } catch (err) { setError(err); } finally { setBusy(false); }
  };

  if (done) {
    return (
      <div className="narrow">
        <div className="card pad">
          <h1>✓ {done.member.name} registered</h1>
          {done.membership
            ? <p>Membership active until <b>{fmt.dateTime(done.membership.expiresAt)}</b>.</p>
            : <p className="muted">No payment recorded yet — record it from the member page to activate.</p>}
          {done.activationCode && (
            <div className="code-box">
              <span className="muted">App activation code (give this to the member)</span>
              <b className="code">{done.activationCode.code}</b>
              <span className="muted small">On their phone: open <b>{window.location.origin}/member</b> → “I registered at the counter” → email + this code. Valid until {fmt.date(done.activationCode.expiresAt)}.</span>
            </div>
          )}
          <div className="row gap">
            <a className="btn btn-primary" href={`/cards/${done.physicalCard.id}/print`} target="_blank" rel="noreferrer">Print membership card</a>
            <Link className="btn" to={`/members/${done.member.id}`}>Open member</Link>
            <button className="btn" onClick={() => { setDone(null); setForm({ ...form, name: '', email: '', phone: '', notes: '', reference: '' }); }}>Register another</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="narrow">
      <h1>New member</h1>
      <form className="card pad form" onSubmit={submit}>
        <label>Phone *<input type="tel" value={form.phone} onChange={set('phone')} required maxLength={30} pattern="^\D*(\d\D*){6,}$" title="At least 6 digits" autoFocus placeholder="+374 …" /></label>
        <div className="grid2">
          <label>Full name <span className="muted small">(optional)</span><input value={form.name} onChange={set('name')} maxLength={100} /></label>
          <label>Email <span className="muted small">(optional, needed for the app)</span><input type="email" value={form.email} onChange={set('email')} /></label>
        </div>
        <label>Notes<textarea rows={2} value={form.notes} onChange={set('notes')} /></label>
        <fieldset className="pay">
          <label className="check"><input type="checkbox" checked={form.paid} onChange={set('paid')} /> Payment of {fmt.money(priceCents)} received now — activate 6-month membership</label>
          {form.paid && (
            <div className="grid2">
              <label>Method
                <select value={form.method} onChange={set('method')}>
                  <option value="cash">Cash</option><option value="card_terminal">Card terminal</option><option value="other">Other</option>
                </select>
              </label>
              <label>Receipt / reference<input value={form.reference} onChange={set('reference')} /></label>
            </div>
          )}
        </fieldset>
        <ErrorNote error={error} />
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Saving…' : form.paid ? 'Register & activate' : 'Register'}</button>
      </form>
    </div>
  );
}

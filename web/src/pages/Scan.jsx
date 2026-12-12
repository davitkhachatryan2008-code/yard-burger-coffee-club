import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Scanner from '../components/Scanner.jsx';
import { api } from '../api.js';
import { useFormatters } from '../util.jsx';

// Two-step flow: scan -> verify (lookup) -> staff taps Confirm -> redeem.
// The server re-checks everything at redeem time, so a stale lookup can never double-redeem.
export default function Scan() {
  const [phase, setPhase] = useState('idle'); // idle | checking | result | redeeming
  const [result, setResult] = useState(null);
  const [qr, setQr] = useState('');
  const [manual, setManual] = useState('');
  const [error, setError] = useState(null);
  const idemKey = useRef(null);
  const resetTimer = useRef(null);
  const fmt = useFormatters();

  const reset = () => {
    clearTimeout(resetTimer.current);
    setPhase('idle'); setResult(null); setQr(''); setError(null); idemKey.current = null;
  };
  useEffect(() => () => clearTimeout(resetTimer.current), []);

  const lookup = async (value) => {
    clearTimeout(resetTimer.current);
    setPhase('checking'); setError(null); setQr(value);
    idemKey.current = crypto.randomUUID(); // one key per scan; reused if Confirm is retried
    try {
      const r = await api('/api/scan/lookup', { method: 'POST', body: { qr: value } });
      setResult(r); setPhase('result');
      if (!r.ok) resetTimer.current = setTimeout(reset, 12000);
    } catch (e) { setError(e); setPhase('idle'); }
  };

  const redeem = async () => {
    setPhase('redeeming'); setError(null);
    try {
      const r = await api('/api/scan/redeem', { method: 'POST', body: { qr, idempotencyKey: idemKey.current }, allowStatus: [409] });
      setResult(r); setPhase('result');
      resetTimer.current = setTimeout(reset, r.result === 'redeemed' ? 5000 : 12000);
    } catch (e) {
      setError(e); setPhase('result'); // keep the same idempotency key so a retry is safe
    }
  };

  const tone = !result ? '' : result.result === 'redeemed' ? 'success' : result.ok ? 'ready' : 'fail';

  return (
    <div className="scan-page">
      <section className="scan-left">
        <Scanner onScan={lookup} paused={phase !== 'idle'} />
        <form className="manual" onSubmit={(e) => { e.preventDefault(); if (manual.trim()) { lookup(manual.trim()); setManual(''); } }}>
          <input placeholder="Or type card number, e.g. 4821-7730" value={manual} onChange={(e) => setManual(e.target.value)} inputMode="numeric" />
          <button className="btn">Check</button>
        </form>
      </section>

      <section className={`scan-result card tone-${tone}`} aria-live="polite">
        {phase === 'idle' && !error && (
          <div className="placeholder">
            <div className="big-icon">⌗</div>
            <h2>Ready to scan</h2>
            <p className="muted">Hold the member's app QR code or physical card up to the camera.</p>
            <p className="muted small">Tip: hold it about 15–20 cm (a hand's width) away, not right against the camera. Phone screen too dark? Ask them to turn up the brightness.</p>
          </div>
        )}
        {phase === 'checking' && <div className="placeholder"><div className="spinner" /><p>Checking membership…</p></div>}

        {result && phase !== 'checking' && (
          <>
            <div className="result-head">
              <div className="result-icon">{result.result === 'redeemed' ? '✓' : result.ok ? '☕' : '✕'}</div>
              <div>
                <h2>{result.member?.name || 'Unknown card'}</h2>
                <p className="result-msg">{result.message}</p>
              </div>
            </div>
            <dl className="facts">
              {result.membership && <><dt>Valid until</dt><dd>{fmt.dateTime(result.membership.expiresAt)}</dd></>}
              {result.card && <><dt>Scanned</dt><dd>{result.card.kind === 'app' ? 'App QR' : 'Physical card'} · {result.card.cardNumber}</dd></>}
              {result.redemption && <><dt>{result.result === 'redeemed' ? 'Redeemed' : 'Already redeemed'}</dt>
                <dd>{fmt.time(result.redemption.at)} by {result.redemption.staffName}</dd></>}
            </dl>
            <div className="result-actions">
              {result.result === 'eligible' && (
                <button className="btn btn-primary btn-xl" onClick={redeem} disabled={phase === 'redeeming'}>
                  {phase === 'redeeming' ? 'Confirming…' : 'Confirm free coffee'}
                </button>
              )}
              <button className="btn" onClick={reset}>{result.result === 'eligible' ? 'Cancel' : 'Scan next'}</button>
              {result.member && <Link className="btn-link" to={`/members/${result.member.id}`}>Open member</Link>}
            </div>
          </>
        )}
        {error && <div className="note note-error">{error.message} {phase === 'result' && 'You can safely tap Confirm again.'}</div>}
      </section>
    </div>
  );
}

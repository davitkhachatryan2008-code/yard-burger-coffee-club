import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useApi, useFormatters, useConfig, todayIn, ErrorNote } from '../util.jsx';

const SHOWN = 500; // rows drawn on screen; the CSV export always has every row

export default function History({ isAdmin }) {
  const { timezone } = useConfig();
  const today = todayIn(timezone);
  const monthStart = today.slice(0, 8) + '01';
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [voided, setVoided] = useState(false);
  const { data, error, reload } = useApi(`/api/admin/redemptions?from=${from}&to=${to}&includeVoided=${voided}`);
  const [actionError, setActionError] = useState(null);
  const fmt = useFormatters();

  const voidOne = async (r) => {
    const reason = window.prompt(`Void ${r.memberName}'s coffee on ${fmt.day(r.day)}? Reason:`);
    if (!reason) return;
    try { await api(`/api/admin/redemptions/${r.id}/void`, { method: 'POST', body: { reason } }); reload(); }
    catch (e) { setActionError(e); }
  };

  const exportCsv = () => {
    const rows = [['day', 'time', 'member', 'card', 'card_number', 'staff', 'voided', 'void_reason'],
      ...(data?.redemptions || []).map((r) => [r.day, fmt.time(r.at), r.memberName, r.cardKind, r.cardNumber, r.staffName, r.voidedAt ? 'yes' : '', r.voidReason || ''])];
    const csv = rows.map((row) => row.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `redemptions_${from}_${to}.csv`;
    a.click();
  };

  return (
    <div>
      <div className="page-head">
        <h1>Redemption history</h1>
        <button className="btn" onClick={exportCsv} disabled={!data?.redemptions.length}>Export CSV</button>
      </div>
      <div className="toolbar">
        <label>From <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={voided} onChange={(e) => setVoided(e.target.checked)} /> Include voided</label>
        <span className="muted">{data?.redemptions.length ?? 0} redemptions</span>
      </div>
      <ErrorNote error={error || actionError} />
      {data?.truncated && <div className="note note-error">This date range has more than 20,000 coffees — only the newest 20,000 are included. Choose a shorter range.</div>}
      {data?.redemptions.length > SHOWN && <p className="muted small">Showing the newest {SHOWN} here. <b>Export CSV</b> includes all {data.redemptions.length}.</p>}
      <div className="card">
        <table className="table">
          <thead><tr><th>Day</th><th>Time</th><th>Member</th><th className="hide-sm">Card</th><th className="hide-sm">Staff</th><th></th></tr></thead>
          <tbody>
            {data?.redemptions.slice(0, SHOWN).map((r) => (
              <tr key={r.id} className={r.voidedAt ? 'voided' : ''}>
                <td>{fmt.day(r.day)}</td><td>{fmt.time(r.at)}</td>
                <td><Link to={`/members/${r.memberId}`}>{r.memberName}</Link></td>
                <td className="hide-sm">{r.cardKind === 'app' ? 'App' : 'Card'} {r.cardNumber}</td>
                <td className="hide-sm">{r.staffName}</td>
                <td className="right">{r.voidedAt ? <span className="muted small">voided</span> : isAdmin && <button className="btn btn-s" onClick={() => voidOne(r)}>Void</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

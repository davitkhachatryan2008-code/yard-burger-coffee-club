import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, subscribeEvents } from '../api.js';
import { useApi, useFormatters, ErrorNote } from '../util.jsx';

/** Live feed: updates instantly when any staff member anywhere confirms a redemption. */
export default function Today() {
  const [list, setList] = useState([]);
  const [live, setLive] = useState(false);
  const stats = useApi('/api/admin/stats');
  const [error, setError] = useState(null);
  const fmt = useFormatters();

  useEffect(() => {
    const load = () => api('/api/scan/today').then((d) => { setList(d.redemptions); setError(null); }, setError);
    load();
    return subscribeEvents((ev) => {
      if (ev.type === 'hello') setLive(true);
      if (ev.type === 'resync') { setLive(false); load(); }
      if (ev.type === 'redemption.created') {
        setList((l) => (l.some((r) => r.id === ev.redemptionId) ? l : [{
          id: ev.redemptionId, at: ev.redeemedAt, memberId: ev.memberId, memberName: ev.memberName,
          cardKind: ev.cardKind, staffName: ev.staffName, fresh: true,
        }, ...l]));
        stats.reload();
      }
      if (ev.type === 'redemption.voided') { load(); stats.reload(); }
      if (ev.type === 'membership.changed') stats.reload();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const s = stats.data;
  return (
    <div>
      <div className="page-head">
        <h1>Today</h1>
        <span className={`live ${live ? 'on' : ''}`}>{live ? '● Live' : '○ Reconnecting…'}</span>
      </div>
      {s && (
        <div className="stats">
          <div className="stat"><b>{list.length}</b><span>Free coffees today</span></div>
          <div className="stat"><b>{s.activeMembers}</b><span>Active members</span></div>
          <div className="stat"><b>{s.expiringSoon}</b><span>Expiring in 14 days</span></div>
          <div className="stat"><b>{fmt.money(s.revenueMonthCents)}</b><span>Sales this month</span></div>
        </div>
      )}
      <ErrorNote error={error} />
      <div className="card">
        {list.length === 0 ? <p className="muted pad">No free coffees redeemed yet today.</p> : (
          <table className="table">
            <thead><tr><th>Time</th><th>Member</th><th>Card</th><th>Staff</th></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className={r.fresh ? 'fresh' : ''}>
                  <td>{fmt.time(r.at)}</td>
                  <td><Link to={`/members/${r.memberId}`}>{r.memberName}</Link></td>
                  <td>{r.cardKind === 'app' ? 'App' : 'Card'}</td>
                  <td>{r.staffName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

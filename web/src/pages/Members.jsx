import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApi, useFormatters, StateBadge, ErrorNote } from '../util.jsx';

export default function Members() {
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [filter, setFilter] = useState('all');
  const navigate = useNavigate();
  const fmt = useFormatters();
  useEffect(() => { const t = setTimeout(() => setDebounced(q), 250); return () => clearTimeout(t); }, [q]);
  const { data, error, loading } = useApi(`/api/admin/members?q=${encodeURIComponent(debounced)}&filter=${filter}`);

  return (
    <div>
      <div className="page-head">
        <h1>Members</h1>
        <Link className="btn btn-primary" to="/members/new">+ New member</Link>
      </div>
      <div className="toolbar">
        <input className="grow" placeholder="Search name, email, phone or card number" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">All</option><option value="active">Active</option>
          <option value="expired">Expired / cancelled</option><option value="none">Never paid</option>
        </select>
      </div>
      <ErrorNote error={error} />
      {data && <p className="muted small">{data.members.length} {data.members.length === 1 ? 'member' : 'members'}</p>}
      <div className="card">
        {loading && !data ? <p className="muted pad">Loading…</p> : data?.members.length === 0 ? <p className="muted pad">No members found.</p> : (
          <table className="table clickable">
            <thead><tr><th>Name</th><th className="hide-sm">Contact</th><th>Status</th><th>Expires</th></tr></thead>
            <tbody>
              {data?.members.map((m) => (
                <tr key={m.id} onClick={() => navigate(`/members/${m.id}`)}>
                  <td><b>{m.name}</b>{m.hasAppAccount && <span className="chip">app</span>}</td>
                  <td className="hide-sm muted">{m.email || m.phone || '—'}</td>
                  <td><StateBadge state={m.state} /></td>
                  <td>{fmt.date(m.expiresAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

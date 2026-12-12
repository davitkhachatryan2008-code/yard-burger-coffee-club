import { useState } from 'react';
import { api, session } from '../api.js';
import { useApi, ErrorNote } from '../util.jsx';
import ConnectPhoneModal, { STAFF_STEPS } from '../ConnectPhoneModal.jsx';

export default function Staff({ me }) {
  const { data, error, reload } = useApi('/api/admin/staff');
  const [form, setForm] = useState({ name: '', email: '', role: 'staff', password: '' });
  const [actionError, setActionError] = useState(null);
  const [phoneFor, setPhoneFor] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const act = async (fn) => { setActionError(null); try { await fn(); reload(); } catch (e) { setActionError(e); } };

  const add = (e) => {
    e.preventDefault();
    act(async () => { await api('/api/admin/staff', { method: 'POST', body: form }); setForm({ name: '', email: '', role: 'staff', password: '' }); });
  };
  const patch = (id, body) => act(() => api(`/api/admin/staff/${id}`, { method: 'PATCH', body }));
  const removeStaff = (u) => {
    if (window.confirm(`Delete ${u.name}'s staff account?\n\nThey disappear from this list. Their name stays on past scans and payments. This cannot be undone.`)) {
      act(() => api(`/api/admin/staff/${u.id}`, { method: 'DELETE' }));
    }
  };
  const [backupBusy, setBackupBusy] = useState(false);
  const downloadBackup = () => act(async () => {
    setBackupBusy(true);
    try {
      const res = await fetch('/api/admin/backup', { headers: { Authorization: `Bearer ${session.get()?.token}` } });
      if (!res.ok) throw new Error('Backup failed. Please try again.');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await res.blob());
      a.download = `coffee-club-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
    } finally { setBackupBusy(false); }
  });
  const resetPw = (u) => {
    const password = window.prompt(`New password for ${u.name} (min 8 characters):`);
    if (password) patch(u.id, { password });
  };

  return (
    <div>
      <h1>Staff accounts</h1>
      <p className="muted">Staff can scan, register members, take payments and print cards. Admins can also cancel memberships, void redemptions, change dates and manage staff.</p>
      <ErrorNote error={error || actionError} />
      <div className="card">
        <table className="table">
          <thead><tr><th>Name</th><th className="hide-sm">Email</th><th>Role</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {data?.staff.map((u) => (
              <tr key={u.id} className={u.active ? '' : 'voided'}>
                <td>{u.name}{u.is_owner && <span className="chip chip-owner">👑 Owner</span>}{u.id === me.id && <span className="chip">you</span>}</td>
                <td className="hide-sm">{u.email}</td>
                <td>
                  <select value={u.role} disabled={u.id === me.id || u.is_owner} onChange={(e) => patch(u.id, { role: e.target.value })}>
                    <option value="staff">Staff</option><option value="admin">Admin</option>
                  </select>
                </td>
                <td>{u.active ? 'Active' : 'Disabled'}</td>
                <td className="right">
                  {u.is_owner && u.id !== me.id ? <span className="muted small">Protected — only the owner can change this account</span> : <>
                  {u.active && <><button className="btn btn-s" onClick={() => setPhoneFor(u)}>📱 Connect phone</button>{' '}</>}
                  <button className="btn btn-s" onClick={() => resetPw(u)}>Reset password</button>{' '}
                  {u.id !== me.id && <button className={`btn btn-s ${u.active ? 'btn-danger' : ''}`} onClick={() => patch(u.id, { active: !u.active })}>{u.active ? 'Disable' : 'Enable'}</button>}
                  {!u.active && u.id !== me.id && <>{' '}<button className="btn btn-s btn-danger" onClick={() => removeStaff(u)}>🗑 Delete</button></>}</>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form className="card pad form narrow-form" onSubmit={add}>
        <h3>Add staff member</h3>
        <div className="grid2">
          <label>Name<input value={form.name} onChange={set('name')} required /></label>
          <label>Email<input type="email" value={form.email} onChange={set('email')} required /></label>
          <label>Role<select value={form.role} onChange={set('role')}><option value="staff">Staff</option><option value="admin">Admin</option></select></label>
          <label>Temporary password<input type="text" minLength={8} value={form.password} onChange={set('password')} required /></label>
        </div>
        <button className="btn btn-primary">Add</button>
      </form>
      <section className="card pad narrow-form">
        <h3>Backup</h3>
        <p className="muted">Download a full copy of all data — members, payments, free coffees and staff. Keep it somewhere safe (it contains customer details).</p>
        <button className="btn" onClick={downloadBackup} disabled={backupBusy}>{backupBusy ? 'Preparing…' : '⬇ Download backup'}</button>
      </section>
      {phoneFor && <ConnectPhoneModal endpoint={`/api/admin/staff/${phoneFor.id}/phone-link`} linkPath="/staff-link"
        title={`Connect ${phoneFor.name}'s phone`} steps={STAFF_STEPS} onClose={() => setPhoneFor(null)} />}
    </div>
  );
}

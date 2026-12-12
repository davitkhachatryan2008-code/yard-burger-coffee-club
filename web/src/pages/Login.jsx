import { useState } from 'react';
import { api } from '../api.js';
import { Link } from 'react-router-dom';
import { ErrorNote, useConfig } from '../util.jsx';

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const { clubName } = useConfig();

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      onLogin(await api('/api/auth/staff/login', { method: 'POST', body: { email, password } }));
    } catch (err) { setError(err); } finally { setBusy(false); }
  };

  return (
    <div className="login-wrap">
      <form className="card login" onSubmit={submit}>
        <div className="login-mark">☕</div>
        <h1>{clubName}</h1>
        <p className="muted">Staff sign in</p>
        <label>Email<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label>Password<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        <ErrorNote error={error} />
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="center" style={{ marginTop: '1rem' }}><Link to="/staff-link">📱 Sign in with a code</Link></p>
        <p className="muted small center" style={{ marginTop: '1rem' }}>Customer? {/* full page load, so the phone sees the customer app, not the staff app */}<a href="/member">Open your membership card →</a></p>
      </form>
    </div>
  );
}

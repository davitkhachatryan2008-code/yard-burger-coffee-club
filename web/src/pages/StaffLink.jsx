import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { ErrorNote } from '../util.jsx';

/** Staff "Connect phone": sign in with the code from the QR (read from the URL hash) or typed in. */
export default function StaffLink({ onLogin }) {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  const signIn = async (c) => {
    setBusy(true); setError(null);
    try {
      onLogin(await api('/api/auth/staff/link', { method: 'POST', body: { code: c } }));
      navigate('/', { replace: true });
    } catch (e) { setError(e); setBusy(false); }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const fromHash = window.location.hash.slice(1);
    if (fromHash) {
      window.history.replaceState(null, '', window.location.pathname);
      signIn(fromHash);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="login-wrap">
      <form className="card login" onSubmit={(e) => { e.preventDefault(); signIn(code); }}>
        <div className="login-mark">☕</div>
        <h1>Staff sign-in</h1>
        <p className="muted">Type the code shown on the computer (📱 Connect phone).</p>
        <label>Code<input value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX"
          autoCapitalize="characters" autoComplete="one-time-code" required /></label>
        <ErrorNote error={error} />
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="muted small center" style={{ marginTop: '1rem' }}><Link to="/login">Sign in with email instead</Link></p>
      </form>
    </div>
  );
}

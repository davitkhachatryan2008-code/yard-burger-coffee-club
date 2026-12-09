import { useContext, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { api, session, setUnauthorizedHandler } from './api.js';
import { ConfigContext } from './util.jsx';
import Login from './pages/Login.jsx';
import Scan from './pages/Scan.jsx';
import Today from './pages/Today.jsx';
import Members from './pages/Members.jsx';
import NewMember from './pages/NewMember.jsx';
import MemberDetail from './pages/MemberDetail.jsx';
import PrintCard from './pages/PrintCard.jsx';
import History from './pages/History.jsx';
import Staff from './pages/Staff.jsx';
import PurchaseComplete from './pages/PurchaseComplete.jsx';
import MemberApp from './member/MemberApp.jsx';
import StaffLink from './pages/StaffLink.jsx';
import ConnectPhoneModal, { STAFF_STEPS } from './ConnectPhoneModal.jsx';
import InstallHint from './InstallHint.jsx';

export default function App() {
  const [user, setUser] = useState(() => session.get()?.user || null);
  const [config, setConfig] = useState({ clubName: 'Coffee Club', priceCents: 2000, currency: 'usd' });
  const navigate = useNavigate();

  useEffect(() => {
    api('/api/config').then(setConfig).catch(() => {});
    setUnauthorizedHandler(() => { session.set(null); setUser(null); });
  }, []);

  const login = (s) => { session.set(s); setUser(s.user); };
  const logout = () => { session.set(null); setUser(null); navigate('/login'); };

  return (
    <ConfigContext.Provider value={config}>
      <Routes>
        <Route path="/purchase-complete" element={<PurchaseComplete />} />
        <Route path="/member/*" element={<MemberApp />} />
        <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login onLogin={login} />} />
        <Route path="/staff-link" element={<StaffLink onLogin={login} />} />
        <Route path="/cards/:id/print" element={user ? <PrintCard /> : <Navigate to="/login" replace />} />
        <Route path="/*" element={user ? <Shell user={user} onLogout={logout} /> : <Navigate to="/login" replace />} />
      </Routes>
    </ConfigContext.Provider>
  );
}

function Shell({ user, onLogout }) {
  const isAdmin = user.role === 'admin';
  const { clubName } = useContext(ConfigContext);
  const [phoneOpen, setPhoneOpen] = useState(false);
  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">☕ <span>{clubName}</span></div>
        <nav>
          <NavLink to="/" end>Scan</NavLink>
          <NavLink to="/today">Today</NavLink>
          <NavLink to="/members">Members</NavLink>
          <NavLink to="/history">History</NavLink>
          {isAdmin && <NavLink to="/staff">Staff</NavLink>}
        </nav>
        <div className="who">
          <button className="btn-link hide-sm" onClick={() => setPhoneOpen(true)}>📱 My phone</button>
          <span>{user.name}{isAdmin ? ' · Admin' : ''}</span>
          <button className="btn-link" onClick={onLogout}>Sign out</button>
        </div>
      </header>
      <main className="content">
        <InstallHint />
        <Routes>
          <Route path="/" element={<Scan />} />
          <Route path="/today" element={<Today />} />
          <Route path="/members" element={<Members />} />
          <Route path="/members/new" element={<NewMember />} />
          <Route path="/members/:id" element={<MemberDetail isAdmin={isAdmin} />} />
          <Route path="/history" element={<History isAdmin={isAdmin} />} />
          {isAdmin && <Route path="/staff" element={<Staff me={user} />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      {phoneOpen && <ConnectPhoneModal endpoint={`/api/admin/staff/${user.id}/phone-link`} linkPath="/staff-link"
        title="Open the staff app on your phone" steps={STAFF_STEPS} onClose={() => setPhoneOpen(false)} />}
    </div>
  );
}

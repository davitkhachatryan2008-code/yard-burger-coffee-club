import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from './api.js';
import { ErrorNote } from './util.jsx';

export const STAFF_STEPS = (<>
  <li>Open the phone <b>camera</b> and point it at this code.</li>
  <li>Tap the link that appears — the staff app opens, already signed in (for 30 days).</li>
  <li>Follow the on-screen tip to <b>Add to Home Screen</b>.</li>
</>);

/**
 * Shows a short-lived sign-in QR (and the same code as text). Scanning it with the phone camera
 * opens `linkPath` already signed in. Used for members (/member/link) and staff (/staff-link).
 */
export default function ConnectPhoneModal({ endpoint, linkPath, title, steps, onClose }) {
  const [qr, setQr] = useState('');
  const [code, setCode] = useState('');
  const [expiresAt, setExpiresAt] = useState(null);
  const [error, setError] = useState(null);
  const create = useCallback(async () => {
    setError(null); setQr('');
    try {
      const r = await api(endpoint, { method: 'POST' });
      const url = `${window.location.origin}${linkPath}#${r.code.replace('-', '')}`;
      setQr(await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 2 }));
      setCode(r.code);
      setExpiresAt(new Date(r.expiresAt));
    } catch (e) { setError(e); }
  }, [endpoint, linkPath]);
  useEffect(() => { create(); }, [create]);

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal card pad connect-phone" onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        <ol className="small">{steps}</ol>
        <ErrorNote error={error} />
        {qr ? <div className="connect-qr" dangerouslySetInnerHTML={{ __html: qr }} /> : !error && <p className="muted center">Creating code…</p>}
        {code && <p className="center">Code: <b className="code">{code}</b></p>}
        {expiresAt && <p className="muted small center">iPhone: if the home-screen app asks for a code, type the code above.
          Valid until {expiresAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</p>}
        <div className="row gap">
          <button className="btn" onClick={create}>New code</button>
          <button className="btn btn-primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}

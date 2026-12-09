import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';

/** Camera QR scanner. Calls onScan(text) once per new code; pauses while `paused`. */
export default function Scanner({ onScan, paused }) {
  const id = useRef(`qr-${Math.random().toString(36).slice(2)}`).current;
  const scanner = useRef(null);
  const last = useRef({ text: '', at: 0 });
  const pausedRef = useRef(paused);
  const onScanRef = useRef(onScan);
  const [error, setError] = useState(null);
  pausedRef.current = paused;
  onScanRef.current = onScan;

  useEffect(() => {
    let cancelled = false;
    const qr = new Html5Qrcode(id, { verbose: false });
    scanner.current = qr;
    qr.start(
      { facingMode: 'environment' },
      { fps: 12, qrbox: (w, h) => { const s = Math.floor(Math.min(w, h) * 0.7); return { width: s, height: s }; } },
      (text) => {
        if (pausedRef.current) return;
        const now = Date.now();
        if (text === last.current.text && now - last.current.at < 4000) return; // debounce same code
        last.current = { text, at: now };
        onScanRef.current(text);
      },
      () => {},
    ).catch((e) => !cancelled && setError(
      String(e).includes('NotAllowed') ? 'Camera permission was denied. Allow camera access in the browser settings.'
        : 'No camera available. Use the card number field below.',
    ));
    return () => {
      cancelled = true;
      if (qr.isScanning) qr.stop().then(() => qr.clear()).catch(() => {});
    };
  }, [id]);

  return (
    <div className="scanner">
      <div id={id} className="scanner-view" />
      {error && <div className="scanner-error">{error}</div>}
    </div>
  );
}

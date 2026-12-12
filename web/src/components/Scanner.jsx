import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';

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
    // QR only (much faster than trying every barcode type), and the phone's own fast reader where it has one.
    const qr = new Html5Qrcode(id, {
      verbose: false,
      formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
      experimentalFeatures: { useBarCodeDetectorIfSupported: true },
    });
    scanner.current = qr;
    qr.start(
      { facingMode: 'environment' },
      {
        fps: 15,
        qrbox: (w, h) => { const s = Math.floor(Math.min(w, h) * 0.85); return { width: s, height: s }; },
        // Sharper picture, so a small printed QR is readable from a comfortable distance
        // (iPhones can't focus closer than ~15 cm).
        videoConstraints: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
      },
      (text) => {
        if (pausedRef.current) return;
        const now = Date.now();
        if (text === last.current.text && now - last.current.at < 4000) return; // debounce same code
        last.current = { text, at: now };
        onScanRef.current(text);
      },
      () => {},
    ).then(() => {
      // Keep focusing, and zoom in a little where the camera allows it, so the card can be held
      // farther away (where iPhones can focus) and still fill the frame.
      try {
        const caps = qr.getRunningTrackCapabilities() || {};
        const advanced = [];
        if (caps.focusMode?.includes?.('continuous')) advanced.push({ focusMode: 'continuous' });
        if (caps.zoom?.max >= 1.5) advanced.push({ zoom: Math.min(2, caps.zoom.max) });
        if (advanced.length) qr.applyVideoConstraints({ advanced }).catch(() => {});
      } catch { /* not supported: fine */ }
    }).catch((e) => !cancelled && setError(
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

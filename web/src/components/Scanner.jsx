import { useEffect, useRef, useState } from 'react';
import { loadQrReader, readQr } from '../qrReader.js';

/** Camera QR scanner. Calls onScan(text) once per new code; pauses while `paused`. */
export default function Scanner({ onScan, paused }) {
  const videoRef = useRef(null);
  const last = useRef({ text: '', at: 0 });
  const pausedRef = useRef(paused);
  const onScanRef = useRef(onScan);
  const [error, setError] = useState(null);
  pausedRef.current = paused;
  onScanRef.current = onScan;

  useEffect(() => {
    let stopped = false;
    let stream = null;
    let timer = null;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const tick = async () => {
      if (stopped) return;
      const video = videoRef.current;
      try {
        if (!pausedRef.current && video && video.readyState >= 2 && video.videoWidth) {
          // Read the middle of the picture (where the frame is), at full camera sharpness.
          const vw = video.videoWidth, vh = video.videoHeight;
          const side = Math.floor(Math.min(vw, vh) * 0.9);
          const scale = Math.min(1, 1100 / side); // big enough for small codes, small enough to stay fast
          canvas.width = canvas.height = Math.round(side * scale);
          ctx.drawImage(video, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
          const text = await readQr(ctx.getImageData(0, 0, canvas.width, canvas.height));
          const now = Date.now();
          if (text && !pausedRef.current && !(text === last.current.text && now - last.current.at < 4000)) {
            last.current = { text, at: now };
            navigator.vibrate?.(60);
            onScanRef.current(text);
          }
        }
      } catch { /* one bad frame: try the next */ }
      if (!stopped) timer = setTimeout(tick, 60);
    };

    (async () => {
      try {
        loadQrReader().catch(() => {}); // start loading the reader while the camera starts
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        const video = videoRef.current;
        video.srcObject = stream;
        await video.play().catch(() => {});
        // Keep refocusing, and zoom in a little where the camera allows it: the card can then be
        // held a hand's width away (where iPhones can focus) and still fill the frame.
        const track = stream.getVideoTracks()[0];
        const caps = track.getCapabilities?.() || {};
        const advanced = [];
        if (caps.focusMode?.includes?.('continuous')) advanced.push({ focusMode: 'continuous' });
        if (caps.zoom?.max >= 1.5) advanced.push({ zoom: Math.min(1.8, caps.zoom.max) });
        if (advanced.length) track.applyConstraints({ advanced }).catch(() => {});
        tick();
      } catch (e) {
        if (stopped) return;
        setError(e?.name === 'NotAllowedError' ? 'Camera permission was denied. Allow camera access in the browser settings.'
          : 'No camera available. Use the card number field below.');
      }
    })();

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="scanner">
      <video ref={videoRef} className="scanner-video" playsInline muted autoPlay />
      {!error && <div className="scanner-frame" aria-hidden="true" />}
      {error && <div className="scanner-error">{error}</div>}
    </div>
  );
}

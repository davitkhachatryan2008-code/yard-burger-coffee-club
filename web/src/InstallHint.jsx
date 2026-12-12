import { useState } from 'react';

/** Staff app on a phone: tip to put it on the home screen. Hidden on computers and once installed. */
export default function InstallHint({ storageKey = 'cc_staff_install_hint' }) {
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone;
  const phone = window.matchMedia?.('(pointer: coarse)').matches && window.innerWidth < 900;
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(storageKey) === 'hide'; } catch { return false; } });
  if (standalone || !phone || hidden) return null;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const hide = () => { try { localStorage.setItem(storageKey, 'hide'); } catch { /* ignore */ } setHidden(true); };
  return (
    <div className="note note-ok install-hint">
      <b>Add the staff app to your home screen</b>
      <div className="small">{ios
        ? <>In Safari, tap the Share button (□↑), then “Add to Home Screen”.<br />
          Then open the orange <b>YB Staff</b> icon. iPhone asks you to sign in once more there —
          tap <b>📱 Sign in with a code</b> and type the same code (it works for 10 minutes), or use your email.</>
        : 'In Chrome, tap the ⋮ menu, then “Add to Home screen” or “Install app”.'}</div>
      <button className="btn-link" onClick={hide}>Got it</button>
    </div>
  );
}

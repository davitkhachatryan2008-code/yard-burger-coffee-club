import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import './styles.css';

// Staff pages install as "YB Staff" (opens the staff app); /member keeps the customer app manifest.
if (!window.location.pathname.startsWith('/member')) {
  document.querySelector('link[rel="manifest"]')?.setAttribute('href', '/manifest-staff.webmanifest');
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', 'YB Staff');
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);

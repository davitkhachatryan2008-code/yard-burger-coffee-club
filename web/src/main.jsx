import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import './styles.css';

// The server picks the home-screen app (customer "Yard Burger" or staff "YB Staff") per page
// in the HTML itself — see server/src/index.js. Phones read it before this script runs.

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);

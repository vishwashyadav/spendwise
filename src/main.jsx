import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './style.css';
import './transactions-mobile.css';
import './mobile-transaction-redesign.css';
import MobileRedesignHost from './mobile-transaction-redesign.jsx';

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(registration => registration.update()).catch(error => console.error('Spendwise service worker update failed:', error));
  });
}

const root = createRoot(document.getElementById('root'));
root.render(<React.StrictMode><App/><MobileRedesignHost/></React.StrictMode>);

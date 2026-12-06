import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { PublicEventPage } from './ui/Events.jsx';
import 'ag-grid-community/styles/ag-grid.css';
import 'ag-grid-community/styles/ag-theme-quartz.css';
import './app.css';

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(registration => registration.update()).catch(error => console.error('Spendwise service worker update failed:', error));
  });
}

// /?event=TOKEN opens an event's public read-only page without signing in.
const shareToken = new URLSearchParams(window.location.search).get('event');
createRoot(document.getElementById('root')).render(<React.StrictMode>{shareToken ? <PublicEventPage token={shareToken}/> : <App/>}</React.StrictMode>);

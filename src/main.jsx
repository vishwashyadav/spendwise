import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import 'ag-grid-community/styles/ag-grid.css';
import 'ag-grid-community/styles/ag-theme-quartz.css';
import './app.css';

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(registration => registration.update()).catch(error => console.error('Spendwise service worker update failed:', error));
  });
}

createRoot(document.getElementById('root')).render(<React.StrictMode><App/></React.StrictMode>);


import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import { App } from './App';
import { installChunkSkewHandler } from './utils/lazyWithReload';
import { getHeartThemeById } from './config/themes';
import { registerServiceWorker } from './services/pwa/registerServiceWorker';
import { applyHeartThemeToDocument, loadSavedThemeId } from './services/themeRuntime';

// Apply saved theme tokens synchronously before first React paint (zero flash of wrong theme)
if (typeof document !== 'undefined') {
  applyHeartThemeToDocument(getHeartThemeById(loadSavedThemeId()));
}

// Suppress benign Chromium ResizeObserver loop notifications emitted by Recharts ResponsiveContainer during grid/drawer transitions
if (typeof window !== 'undefined') {
  installChunkSkewHandler();
  if (import.meta.env.VITE_DIAL_IN === '1') {
    // The private dial-in copy opens on the instrument itself and keeps no offline copy
    if (!window.location.hash.startsWith('#/')) window.location.hash = '#/lab/mechanics_somatic_suite/seismic';
  } else {
    registerServiceWorker();
  }
  window.addEventListener(
    'error',
    (e: ErrorEvent) => {
      if (
        e.message === 'ResizeObserver loop completed with undelivered notifications.' ||
        e.message === 'ResizeObserver loop limit exceeded'
      ) {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    },
    true
  );
}

// Timeline Anchor: Restore Point - The Harmonic Convergence (Chakra Alignment, Phase Locking, Full Physics Suite)
const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

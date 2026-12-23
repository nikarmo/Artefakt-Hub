import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (Capacitor.isNativePlatform()) {
    // Native Android APK serves bundled assets locally — never cache them behind a PWA Service Worker,
    // and immediately purge any stale SW/caches left over from earlier APK versions.
    void (async () => {
      try {
        const hadController = Boolean(navigator.serviceWorker.controller);
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((reg) => reg.unregister()));
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((key) => caches.delete(key)));
        }
        if (hadController && !sessionStorage.getItem('artefakthub.sw_cleared')) {
          sessionStorage.setItem('artefakthub.sw_cleared', '1');
          window.location.reload();
        }
      } catch {
        // Ignore cleanup errors on restricted WebViews
      }
    })();
  } else {
    window.addEventListener('load', () => {
      void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    });
  }
}

createRoot(document.getElementById('root')!).render(<App />);

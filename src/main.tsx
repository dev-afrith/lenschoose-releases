import {createRoot} from 'react-dom/client';
import {Capacitor} from '@capacitor/core';
import App from './App.tsx';
import './index.css';

if (Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
  void (async () => {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      let hadRegistrations = false;
      for (const reg of registrations) {
        if (await reg.unregister()) {
          hadRegistrations = true;
        }
      }
      if ('caches' in window) {
        const cacheKeys = await caches.keys();
        await Promise.all(cacheKeys.map((key) => caches.delete(key)));
      }
      if (hadRegistrations && !sessionStorage.getItem('lc_sw_cleaned')) {
        sessionStorage.setItem('lc_sw_cleaned', '1');
        window.location.reload();
      }
    } catch {
      // Ignore Service Worker cleanup errors in WebView
    }
  })();
}

(window as unknown as { __LC_APP_MOUNTED__?: boolean }).__LC_APP_MOUNTED__ = true;
createRoot(document.getElementById('root')!).render(<App />);

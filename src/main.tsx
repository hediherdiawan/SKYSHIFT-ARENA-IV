import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { PWAInstallPrompt } from './components/PWAInstallPrompt.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <>
    <App />
    {import.meta.env.MODE !== 'android' && <PWAInstallPrompt />}
  </>
);

// The service worker caches only the app shell and same-origin static assets.
// API, Firebase and WebSocket traffic always remain live.
if ('serviceWorker' in navigator && import.meta.env.PROD && import.meta.env.MODE !== 'android') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/SKYSHIFT-ARENA-IV/sw.js', { scope: '/SKYSHIFT-ARENA-IV/' })
      .then((registration) => registration.update().catch(() => undefined))
      .catch((error) => console.error('SKYSHIFT ARENA IV service worker registration failed:', error));
  });
}

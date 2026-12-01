import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(<App />);

// Progressive Web App support. The service worker only caches the application
// shell and same-origin static assets; API, Firebase and WebSocket traffic stay live.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' })
      .then((registration) => registration.update().catch(() => undefined))
      .catch((error) => console.error('SKYSHIFT ARENA IV service worker registration failed:', error));
  });
}

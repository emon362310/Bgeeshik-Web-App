import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Recover automatically once if a stale cached HTML tries to load an old chunk after a Vercel deploy
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', () => {
    const key = 'bagishik_preload_reloaded';
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, '1');
      window.location.reload();
    }
  });
}

registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, registration) {
    if (registration) {
      void registration.update();
    }
  },
  onRegisterError() {
    // Ignore SW registration issues on restricted browsers
  },
});

createRoot(document.getElementById('root')!).render(<App />);

import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { AppErrorBoundary } from './presentation/components/AppErrorBoundary';
import {
  registerAppServiceWorker,
  unregisterDevServiceWorkers,
} from './pwa/registerServiceWorker';

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);

if (typeof window !== 'undefined') {
  if (import.meta.env.PROD) {
    window.addEventListener('load', () => {
      void registerAppServiceWorker();
    });
  } else {
    void unregisterDevServiceWorkers();
  }
}

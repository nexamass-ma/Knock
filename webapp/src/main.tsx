import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import './lib/install';

// The website and the app load separately, so visitors to the website don't download the app.
const isApp = window.location.pathname.startsWith('/app');
const Page = isApp ? lazy(() => import('./App').then((m) => ({ default: m.App }))) : lazy(() => import('./screens/Landing').then((m) => ({ default: m.Landing })));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={null}>
      <Page />
    </Suspense>
  </StrictMode>,
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

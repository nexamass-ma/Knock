import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/plus-jakarta-sans';
import './styles.css';
import './lib/install';
import './lib/dev';

// A friend's invite link (?ref=CODE) is remembered until they sign up.
try {
  const ref = new URLSearchParams(location.search).get('ref');
  if (ref) localStorage.setItem('knock.ref', ref.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12));
} catch {
  /* private mode */
}
// A password reset link can land on the website: send it to the app, keeping the token.
if (!location.pathname.startsWith('/app') && /type=recovery/.test(location.hash)) location.replace('/app' + location.hash);

// The website and the app load separately, so visitors to the website don't download the app.
const path = window.location.pathname.replace(/\/+$/, '') || '/';
const isApp = path.startsWith('/app');
const isLegal = ['/privacy', '/terms', '/risk', '/cookies'].includes(path);
const Page = isApp
  ? lazy(() => import('./App').then((m) => ({ default: m.App })))
  : isLegal
    ? lazy(() => import('./screens/Legal').then((m) => ({ default: () => <m.LegalPage path={path} /> })))
    : lazy(() => import('./screens/Landing').then((m) => ({ default: m.Landing })));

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

// "Install Knock on your phone": Android/Chrome gives us an install prompt we can
// trigger from a button; iPhone needs Share > Add to Home Screen, so we show the steps.
type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let deferred: BIP | null = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e as BIP;
});
window.addEventListener('appinstalled', () => {
  deferred = null;
  try {
    localStorage.setItem('knock.installed', '1');
  } catch {
    /* ignore */
  }
});

export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

export const platform = (): 'ios' | 'android' | 'other' => {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
};

/** Show the pop-up unless Knock is already installed or opened from the home screen. */
export function shouldOfferInstall() {
  if (isStandalone()) return false;
  try {
    if (localStorage.getItem('knock.installed')) return false;
    if (sessionStorage.getItem('knock.installOffered')) return false;
  } catch {
    /* ignore */
  }
  return true;
}

export function markOffered() {
  try {
    sessionStorage.setItem('knock.installOffered', '1');
  } catch {
    /* ignore */
  }
}

export const canPrompt = () => !!deferred;

export async function promptInstall() {
  if (!deferred) return false;
  const d = deferred;
  deferred = null;
  await d.prompt();
  const { outcome } = await d.userChoice;
  return outcome === 'accepted';
}

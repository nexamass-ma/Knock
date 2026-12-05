// Developer tools (sandbox simulators) stay hidden so customers see finished screens.
// Turn them on by tapping the version line at the bottom of Me five times.
const KEY = 'knock.dev';
export const devOn = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};
export function applyDev() {
  document.documentElement.classList.toggle('dev', devOn());
}
export function toggleDev() {
  try {
    if (devOn()) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, '1');
  } catch {
    /* ignore */
  }
  applyDev();
  return devOn();
}
applyDev();

// Tiny stack navigator that plays well with the phone's back button/gesture:
// every push adds a browser history entry, and Back pops the top screen.
import { useSyncExternalStore } from 'react';

export type Route = { name: string; params?: Record<string, string> };

let stack: Route[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function useStack() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => stack,
  );
}

export function push(name: string, params?: Record<string, string>) {
  stack = [...stack, { name, params }];
  history.pushState({ depth: stack.length }, '');
  emit();
}

/** Replaces the top screen (used for "done" screens, so Back skips the form). */
export function replace(name: string, params?: Record<string, string>) {
  stack = stack.length ? [...stack.slice(0, -1), { name, params }] : [{ name, params }];
  emit();
}

export function back() {
  if (stack.length) history.back();
}

/** Clears every pushed screen (back to the tabs). */
export function reset() {
  const n = stack.length;
  stack = [];
  emit();
  if (n) history.go(-n);
}

window.addEventListener('popstate', () => {
  if (stack.length) {
    stack = stack.slice(0, -1);
    emit();
  }
});

let homeTick = 0;
/** Clears the stack and switches the tab bar back to Home. */
export function goHome() {
  homeTick++;
  reset();
  emit();
}
export function useHomeTick() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => homeTick,
  );
}

// Test hook: lets automated screen checks open any screen when developer tools are on.
try {
  if (localStorage.getItem('knock.dev') === '1') (window as unknown as Record<string, unknown>).__knockNav = { push, reset };
} catch {
  /* ignore */
}

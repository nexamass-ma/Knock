// Small helpers that make the web app feel like a phone app: haptics, a number
// that counts up, pull-to-refresh and the iOS-style swipe from the left edge to go back.
import { RefObject, useEffect, useRef, useState } from 'react';

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Light vibration where the phone supports it (Android Chrome). iOS ignores it silently. */
export function haptic(kind: 'tap' | 'success' | 'error' = 'tap') {
  try {
    navigator.vibrate?.(kind === 'tap' ? 8 : kind === 'success' ? [14, 40, 22] : [30, 50, 30]);
  } catch {
    /* not supported */
  }
}

/** Animates from the previous value to the new one, so a balance change is visible. */
export function useCountUp(value: number, ms = 600) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value || reduced()) {
      from.current = value;
      setShown(value);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      const v = start + (value - start) * e;
      setShown(v);
      from.current = v;
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown;
}

/**
 * Pull down at the top of a scroll area to refresh. Returns the pull distance
 * (for the indicator) and whether a refresh is running.
 */
export function usePullToRefresh(ref: RefObject<HTMLElement | null>, onRefresh: () => Promise<unknown> | void) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const cb = useRef(onRefresh);
  cb.current = onRefresh;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let y0: number | null = null;
    let d = 0;
    const down = (e: TouchEvent) => {
      y0 = el.scrollTop <= 0 ? e.touches[0].clientY : null;
      d = 0;
    };
    const move = (e: TouchEvent) => {
      if (y0 === null) return;
      const dy = e.touches[0].clientY - y0;
      if (dy <= 0 || el.scrollTop > 0) {
        if (d) setPull((d = 0));
        return;
      }
      d = Math.min(110, dy * 0.5);
      setPull(d);
      if (e.cancelable && dy > 8) e.preventDefault();
    };
    const up = async () => {
      if (y0 === null) return;
      y0 = null;
      if (d >= 64) {
        haptic();
        setBusy(true);
        setPull(56);
        try {
          await Promise.all([cb.current(), new Promise((r) => setTimeout(r, 500))]);
        } finally {
          setBusy(false);
          setPull(0);
        }
      } else setPull(0);
      d = 0;
    };
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', up);
    el.addEventListener('touchcancel', up);
    return () => {
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', up);
      el.removeEventListener('touchcancel', up);
    };
  }, [ref]);
  return { pull, busy };
}

/**
 * Swipe from the left edge to go back, with the screen following the finger.
 * The element is moved directly (no re-render per frame).
 */
export function useEdgeSwipeBack(ref: RefObject<HTMLElement | null>, onBack: () => void, enabled: boolean) {
  const cb = useRef(onBack);
  cb.current = onBack;
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    let x0: number | null = null;
    let y0 = 0;
    let t0 = 0;
    let dx = 0;
    let locked: boolean | null = null;
    const under = () => el.previousElementSibling as HTMLElement | null;
    const down = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t.clientX > 28) return;
      x0 = t.clientX;
      y0 = t.clientY;
      t0 = performance.now();
      dx = 0;
      locked = null;
    };
    const move = (e: TouchEvent) => {
      if (x0 === null) return;
      const t = e.touches[0];
      const mx = t.clientX - x0;
      const my = t.clientY - y0;
      if (locked === null && Math.abs(mx) + Math.abs(my) > 8) locked = Math.abs(mx) > Math.abs(my);
      if (!locked) return;
      if (e.cancelable) e.preventDefault();
      dx = Math.max(0, mx);
      const w = el.offsetWidth || 1;
      el.style.transition = 'none';
      el.style.transform = `translateX(${dx}px)`;
      const u = under();
      if (u) {
        u.style.transition = 'none';
        u.style.transform = `translateX(${-24 + (dx / w) * 24}%)`;
      }
    };
    const up = () => {
      if (x0 === null) return;
      x0 = null;
      if (!locked) return;
      const w = el.offsetWidth || 1;
      const v = dx / Math.max(1, performance.now() - t0);
      const go = dx > w * 0.35 || (v > 0.5 && dx > 40);
      el.style.transition = 'transform .24s cubic-bezier(.2,.7,.2,1)';
      el.style.transform = go ? 'translateX(100%)' : '';
      const u = under();
      if (u) {
        u.style.transition = 'transform .24s cubic-bezier(.2,.7,.2,1)';
        u.style.transform = go ? 'translateX(0)' : '';
      }
      if (go) {
        haptic();
        setTimeout(() => {
          if (u) u.style.transform = u.style.transition = '';
          cb.current();
        }, 230);
      } else
        setTimeout(() => {
          el.style.transition = '';
          if (u) u.style.transition = '';
        }, 260);
    };
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', up);
    el.addEventListener('touchcancel', up);
    return () => {
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', up);
      el.removeEventListener('touchcancel', up);
    };
  }, [ref, enabled]);
}

/** Drag a bottom sheet down to close it. */
export function useDragToClose(ref: RefObject<HTMLElement | null>, onClose: () => void, open: boolean) {
  const cb = useRef(onClose);
  cb.current = onClose;
  useEffect(() => {
    const el = ref.current;
    if (!el || !open) return;
    let y0: number | null = null;
    let dy = 0;
    let t0 = 0;
    const down = (e: TouchEvent) => {
      const target = e.target as HTMLElement;
      // Only from the grip/title area, or anywhere if the sheet is not scrolled.
      if (target.closest('button,input,select,textarea') && !target.closest('.sheet-grip')) return;
      y0 = e.touches[0].clientY;
      t0 = performance.now();
      dy = 0;
    };
    const move = (e: TouchEvent) => {
      if (y0 === null) return;
      dy = Math.max(0, e.touches[0].clientY - y0);
      el.style.transition = 'none';
      el.style.transform = `translateY(${dy}px)`;
      if (dy > 4 && e.cancelable) e.preventDefault();
    };
    const up = () => {
      if (y0 === null) return;
      y0 = null;
      const v = dy / Math.max(1, performance.now() - t0);
      el.style.transition = 'transform .22s cubic-bezier(.2,.7,.2,1)';
      if (dy > 110 || (v > 0.6 && dy > 30)) {
        el.style.transform = 'translateY(110%)';
        setTimeout(() => cb.current(), 180);
      } else el.style.transform = '';
    };
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', up);
    el.addEventListener('touchcancel', up);
    return () => {
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', up);
      el.removeEventListener('touchcancel', up);
      el.style.transform = el.style.transition = '';
    };
  }, [ref, open]);
}

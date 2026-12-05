// Live USDT / USDC to Naira market rates.
//
// Source: CoinGecko's public price API, fetched from the browser every minute
// while the app is open (and on pull-to-refresh). Knock's buy and sell prices
// are the market mid plus or minus a spread. The spread is a sandbox value until
// Knock's fee decision is made; in production every quote comes from Daya with
// a rate_id. If the source cannot be reached, the last good rate is used and
// marked stale; with no rate at all, the sandbox rate is shown and labelled.
import { useSyncExternalStore } from 'react';
import { cryptoBuyNgnPerUsd, cryptoSellNgnPerUsd } from './catalog';

export const RATE_SOURCE = 'CoinGecko';
export const RATE_SOURCE_URL = 'https://www.coingecko.com/en/coins/tether/ngn';
const URL_ = 'https://api.coingecko.com/api/v3/simple/price?ids=tether,usd-coin&vs_currencies=ngn&include_last_updated_at=true';
const KEY = 'knock.rates.v1';
const SPREAD = 0.01; // sandbox: 1% each side of the market mid
const STALE_MS = 5 * 60_000;

export type RateState = {
  usdt: number | null; // NGN per 1 USDT (market mid)
  usdc: number | null;
  sourceTime: number | null; // when CoinGecko last updated the price
  fetchedAt: number | null; // when this app last fetched it
  loading: boolean;
  error: string | null;
};

let state: RateState = (() => {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (c && typeof c.usdt === 'number') return { ...c, loading: false, error: null };
  } catch {
    /* ignore */
  }
  return { usdt: null, usdc: null, sourceTime: null, fetchedAt: null, loading: false, error: null };
})();

const subs = new Set<() => void>();
const set = (p: Partial<RateState>) => {
  state = { ...state, ...p };
  subs.forEach((s) => s());
};

let inflight: Promise<void> | null = null;

export function refreshRates(): Promise<void> {
  if (inflight) return inflight;
  set({ loading: true });
  inflight = (async () => {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 8000);
      const r = await fetch(URL_, { signal: ctl.signal });
      clearTimeout(t);
      if (!r.ok) throw new Error(r.status === 429 ? 'Rate source is busy. Trying again shortly.' : `Rate source answered ${r.status}.`);
      const j = await r.json();
      const usdt = Number(j?.tether?.ngn);
      const usdc = Number(j?.['usd-coin']?.ngn);
      if (!(usdt > 0)) throw new Error('Rate source returned no USDT price.');
      const sourceTime = (Number(j?.tether?.last_updated_at) || Date.now() / 1000) * 1000;
      const next = { usdt, usdc: usdc > 0 ? usdc : usdt, sourceTime, fetchedAt: Date.now() };
      localStorage.setItem(KEY, JSON.stringify(next));
      set({ ...next, loading: false, error: null });
    } catch (e) {
      set({ loading: false, error: (e as Error).name === 'AbortError' ? 'Rate source timed out.' : (e as Error).message || 'Could not reach the rate source.' });
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

let timer: number | undefined;
function start() {
  if (timer) return;
  if (!state.fetchedAt || Date.now() - state.fetchedAt > 30_000) refreshRates();
  timer = window.setInterval(() => document.visibilityState === 'visible' && refreshRates(), 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && (!state.fetchedAt || Date.now() - state.fetchedAt > 60_000)) refreshRates();
  });
}

export function useRates() {
  start();
  return useSyncExternalStore(
    (s) => {
      subs.add(s);
      return () => subs.delete(s);
    },
    () => state,
  );
}

/** Knock buy/sell prices (NGN per $1) derived from the live market, or the sandbox fallback. */
export function knockRates(asset: 'USDT' | 'USDC' = 'USDT') {
  const mid = asset === 'USDC' ? state.usdc ?? state.usdt : state.usdt;
  if (!mid) return { buy: cryptoBuyNgnPerUsd, sell: cryptoSellNgnPerUsd, mid: null as number | null, live: false, stale: false };
  const stale = !state.fetchedAt || Date.now() - state.fetchedAt > STALE_MS;
  return { buy: round2(mid * (1 + SPREAD)), sell: round2(mid * (1 - SPREAD)), mid, live: true, stale };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function rateLabel(s: RateState) {
  if (!s.usdt) return s.loading ? 'Getting live rate…' : 'Live rate unavailable. Showing the sandbox rate.';
  const t = new Date(s.sourceTime ?? s.fetchedAt ?? Date.now()).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  const stale = !s.fetchedAt || Date.now() - s.fetchedAt > STALE_MS;
  return `${stale ? 'Last known market rate' : 'Live market rate'} from ${RATE_SOURCE}, updated ${t}`;
}

export const buyRate = (asset: 'USDT' | 'USDC' = 'USDT') => knockRates(asset).buy;
export const sellRate = (asset: 'USDT' | 'USDC' = 'USDT') => knockRates(asset).sell;

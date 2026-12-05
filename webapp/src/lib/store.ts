// Sandbox backend for the Knock web app. Everything lives in this browser's
// localStorage, so nothing here is real money. The function names mirror the
// operations the Supabase backend will expose, so screens do not change when
// the real API is wired in.
import { useSyncExternalStore } from 'react';
import {
  bankName,
  brandById,
  cardTypeFactor,
  cryptoBuyNgnPerUsd,
  cryptoBySymbol,
  cryptoSellNgnPerUsd,
  tierRules,
} from './catalog';

export type TxStatus = 'pending' | 'completed' | 'failed';
export type TxKind =
  | 'deposit'
  | 'withdrawal'
  | 'giftcard_sell'
  | 'crypto_sell'
  | 'crypto_buy'
  | 'crypto_deposit'
  | 'airtime'
  | 'data'
  | 'electricity'
  | 'cable'
  | 'betting'
  | 'gift_send';

export type Tx = {
  id: string;
  ref: string;
  kind: TxKind;
  title: string;
  amount: number; // NGN, signed: + credit, - debit
  status: TxStatus;
  at: number;
  completeAt?: number;
  details: [string, string][];
  crypto?: { symbol: string; units: number };
};

export type Notice = { id: string; title: string; body: string; at: number; read: boolean };

export type User = {
  name: string;
  email: string;
  phone: string;
  passwordHash: string;
  pin: string | null;
  tier: number;
  createdAt: number;
  balance: number; // NGN
  crypto: Record<string, number>;
  txs: Tx[];
  notices: Notice[];
  accountNumber: string;
  hideBalance: boolean;
};

type DB = { users: Record<string, User>; session: string | null };

const KEY = 'knock.web.sandbox.v1';

function load(): DB {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as DB;
  } catch {
    /* fall through to a fresh sandbox */
  }
  return { users: {}, session: null };
}

let db: DB = load();
const listeners = new Set<() => void>();

function commit() {
  db = { ...db };
  localStorage.setItem(KEY, JSON.stringify(db));
  listeners.forEach((l) => l());
}

// Keep every open tab in step: a change in one tab shows up in the others at once.
window.addEventListener('storage', (e) => {
  if (e.key !== KEY) return;
  db = load();
  listeners.forEach((l) => l());
});

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useMe(): User | null {
  return useSyncExternalStore(subscribe, () => (db.session ? db.users[db.session] ?? null : null));
}

function me(): User {
  const u = db.session ? db.users[db.session] : null;
  if (!u) throw new Error('You are signed out. Log in again.');
  return u;
}

function mutate(fn: (u: User) => void) {
  const u = { ...me() };
  fn(u);
  db.users = { ...db.users, [u.email]: u };
  commit();
}

const rid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10)}`;
const ref = () => 'KNK' + Date.now().toString(36).toUpperCase().slice(-6) + Math.random().toString(36).slice(2, 5).toUpperCase();

async function hash(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('knock-sandbox:' + s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

export const naira = (n: number, dp = 2) =>
  '₦' + n.toLocaleString('en-NG', { minimumFractionDigits: dp, maximumFractionDigits: dp });

// ---------------------------------------------------------------------------
// Auth

export async function signUp(input: { name: string; email: string; phone: string; password: string }) {
  const email = input.email.trim().toLowerCase();
  if (!input.name.trim()) throw new Error('Enter your full name.');
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter a valid email address.');
  if (!/^0?[789][01]\d{8}$/.test(input.phone.replace(/\s/g, ''))) throw new Error('Enter a valid Nigerian phone number.');
  if (input.password.length < 8) throw new Error('Use at least 8 characters for your password.');
  if (db.users[email]) throw new Error('An account with this email already exists. Log in instead.');
  const u: User = {
    name: input.name.trim(),
    email,
    phone: input.phone.replace(/\s/g, ''),
    passwordHash: await hash(input.password),
    pin: null,
    tier: 1,
    createdAt: Date.now(),
    balance: 0,
    crypto: {},
    txs: [],
    notices: [
      {
        id: rid('ntc'),
        title: 'Welcome to Knock',
        body: 'Your Naira account is ready. Deposit by bank transfer, or ask Knock what you want to do.',
        at: Date.now(),
        read: false,
      },
    ],
    accountNumber: '50' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'),
    hideBalance: false,
  };
  db.users = { ...db.users, [email]: u };
  db.session = email;
  commit();
}

export async function logIn(emailRaw: string, password: string) {
  const email = emailRaw.trim().toLowerCase();
  const u = db.users[email];
  if (!u || u.passwordHash !== (await hash(password))) throw new Error('Email or password is not correct.');
  db.session = email;
  commit();
}

export function logOut() {
  db.session = null;
  commit();
}

export function setPin(pin: string) {
  if (!/^\d{4}$/.test(pin)) throw new Error('Your PIN must be 4 digits.');
  mutate((u) => (u.pin = pin));
}

export function checkPin(pin: string) {
  return me().pin === pin;
}

export function toggleHideBalance() {
  mutate((u) => (u.hideBalance = !u.hideBalance));
}

export function markNoticesRead() {
  mutate((u) => (u.notices = u.notices.map((n) => ({ ...n, read: true }))));
}

export function verifyIdentity(bvn: string, nin: string) {
  if (!/^\d{11}$/.test(bvn)) throw new Error('Your BVN is 11 digits.');
  if (!/^\d{11}$/.test(nin)) throw new Error('Your NIN is 11 digits.');
  mutate((u) => {
    u.tier = Math.max(u.tier, 2);
    notify(u, 'You are now Tier 2', 'Withdrawals are unlocked and your limits are higher.', true);
  });
}

// ---------------------------------------------------------------------------
// Ledger helpers

function notify(u: User, title: string, body: string, read = false) {
  u.notices = [{ id: rid('ntc'), title, body, at: Date.now(), read }, ...u.notices].slice(0, 50);
}

function addTx(u: User, tx: Omit<Tx, 'id' | 'ref' | 'at'>): Tx {
  const t: Tx = { ...tx, id: rid('tx'), ref: ref(), at: Date.now() };
  u.txs = [t, ...u.txs];
  if (t.status === 'completed') u.balance = round2(u.balance + t.amount);
  return t;
}

function debit(u: User, amount: number) {
  if (amount <= 0) throw new Error('Enter an amount above zero.');
  if (u.balance < amount) throw new Error(`Not enough balance. You have ${naira(u.balance)}.`);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Settles pending sandbox items whose time has come (trades under review, crypto confirmations). */
export function tick() {
  const u = db.session ? db.users[db.session] : null;
  if (!u) return;
  const now = Date.now();
  if (!u.txs.some((t) => t.status === 'pending' && t.completeAt && t.completeAt <= now)) return;
  mutate((x) => {
    x.txs = x.txs.map((t) => {
      if (t.status !== 'pending' || !t.completeAt || t.completeAt > now) return t;
      const done = { ...t, status: 'completed' as const };
      if (t.kind === 'crypto_deposit' && t.crypto) {
        x.crypto = { ...x.crypto, [t.crypto.symbol]: (x.crypto[t.crypto.symbol] ?? 0) + t.crypto.units };
        notify(x, `${t.crypto.symbol} received`, `${t.crypto.units} ${t.crypto.symbol} is in your crypto wallet.`);
      } else {
        x.balance = round2(x.balance + t.amount);
        notify(x, t.title + ' paid', `${naira(t.amount)} is in your balance.`);
      }
      return done;
    });
  });
}

// ---------------------------------------------------------------------------
// Naira wallet (9PSB in production)

export function simulateDeposit(amount: number) {
  if (!(amount > 0)) throw new Error('Enter an amount above zero.');
  mutate((u) => {
    addTx(u, {
      kind: 'deposit',
      title: 'Bank transfer in',
      amount,
      status: 'completed',
      details: [
        ['From', 'Sandbox Sender · GTBank'],
        ['To', `${u.accountNumber} · 9PSB`],
      ],
    });
    notify(u, 'Deposit received', `${naira(amount)} landed in your Knock account.`);
  });
}

export function withdraw(bank: string, account: string, amount: number) {
  mutate((u) => {
    if (!tierRules[u.tier]?.canWithdraw) throw new Error('Verify your BVN and NIN (Tier 2) to withdraw.');
    if (!/^\d{10}$/.test(account)) throw new Error('Account numbers are 10 digits.');
    debit(u, amount);
    addTx(u, {
      kind: 'withdrawal',
      title: `To ${bankName(bank)}`,
      amount: -amount,
      status: 'completed',
      details: [
        ['Bank', bankName(bank)],
        ['Account', account],
        ['Account name', u.name.toUpperCase() + ' (sandbox)'],
        ['Fee', naira(0)],
      ],
    });
  });
}

// ---------------------------------------------------------------------------
// Gift cards

export function giftQuote(brandId: string, currency: string, cardType: string, face: number) {
  const b = brandById(brandId);
  const rate = Math.round((b.rates[currency] ?? 0) * (cardTypeFactor[cardType] ?? 1));
  return { rate, payout: round2(rate * face) };
}

export function sellGiftCard(p: { brandId: string; currency: string; cardType: string; face: number; code: string }) {
  if (!(p.face > 0)) throw new Error('Enter the card value.');
  if (p.cardType === 'ecode' && p.code.trim().length < 6) throw new Error('Enter the card code.');
  const b = brandById(p.brandId);
  const q = giftQuote(p.brandId, p.currency, p.cardType, p.face);
  let tx!: Tx;
  mutate((u) => {
    tx = addTx(u, {
      kind: 'giftcard_sell',
      title: `${b.name} gift card`,
      amount: q.payout,
      status: 'pending',
      completeAt: Date.now() + 12_000,
      details: [
        ['Card', `${b.name} ${p.currency} · ${p.cardType === 'ecode' ? 'E-code' : 'Physical'}`],
        ['Value', `${p.currency} ${p.face}`],
        ['Rate', `${naira(q.rate, 0)} per ${p.currency}`],
        ['Review', 'Sandbox auto-approves in about 12 seconds'],
      ],
    });
  });
  return tx;
}

export function sendGiftCard(p: { brandId: string; currency: string; value: number; to: string; note: string }) {
  const b = brandById(p.brandId);
  if (!/^\S+@\S+\.\S+$/.test(p.to.trim())) throw new Error("Enter the recipient's email.");
  const cost = round2((b.rates[p.currency] ?? 0) * 1.06 * p.value);
  let tx!: Tx;
  mutate((u) => {
    debit(u, cost);
    tx = addTx(u, {
      kind: 'gift_send',
      title: `${b.name} gift to ${p.to.trim()}`,
      amount: -cost,
      status: 'completed',
      details: [
        ['Card', `${b.name} ${p.currency} ${p.value}`],
        ['Recipient', p.to.trim()],
        ...(p.note.trim() ? ([['Message', p.note.trim()]] as [string, string][]) : []),
      ],
    });
  });
  return tx;
}

export const giftSendCost = (brandId: string, currency: string, value: number) =>
  round2((brandById(brandId).rates[currency] ?? 0) * 1.06 * value);

// ---------------------------------------------------------------------------
// Crypto (Breet in production)

export function cryptoQuote(side: 'buy' | 'sell', symbol: string, ngn: number) {
  const a = cryptoBySymbol(symbol)!;
  const rate = side === 'buy' ? cryptoBuyNgnPerUsd : cryptoSellNgnPerUsd;
  const ngnPerUnit = a.usd * rate;
  return { ngnPerUnit, units: ngn / ngnPerUnit };
}

export function buyCrypto(symbol: string, ngn: number) {
  const a = cryptoBySymbol(symbol);
  if (!a) throw new Error('Pick a coin.');
  const q = cryptoQuote('buy', a.symbol, ngn);
  const units = Number(q.units.toFixed(a.decimals));
  let tx!: Tx;
  mutate((u) => {
    debit(u, ngn);
    u.crypto = { ...u.crypto, [a.symbol]: round8((u.crypto[a.symbol] ?? 0) + units) };
    tx = addTx(u, {
      kind: 'crypto_buy',
      title: `Bought ${a.symbol}`,
      amount: -ngn,
      status: 'completed',
      crypto: { symbol: a.symbol, units },
      details: [
        ['You got', `${units} ${a.symbol}`],
        ['Price', `${naira(q.ngnPerUnit, 0)} per ${a.symbol}`],
      ],
    });
  });
  return tx;
}

export function sellCrypto(symbol: string, units: number) {
  const a = cryptoBySymbol(symbol);
  if (!a) throw new Error('Pick a coin.');
  if (!(units > 0)) throw new Error('Enter an amount above zero.');
  const rate = a.usd * cryptoSellNgnPerUsd;
  const payout = round2(units * rate);
  let tx!: Tx;
  mutate((u) => {
    if ((u.crypto[a.symbol] ?? 0) + 1e-12 < units) throw new Error(`You have ${u.crypto[a.symbol] ?? 0} ${a.symbol}.`);
    u.crypto = { ...u.crypto, [a.symbol]: round8((u.crypto[a.symbol] ?? 0) - units) };
    tx = addTx(u, {
      kind: 'crypto_sell',
      title: `Sold ${a.symbol}`,
      amount: payout,
      status: 'completed',
      crypto: { symbol: a.symbol, units },
      details: [
        ['You sold', `${units} ${a.symbol}`],
        ['Price', `${naira(rate, 0)} per ${a.symbol}`],
      ],
    });
  });
  return tx;
}

export function simulateCryptoDeposit(symbol: string, units: number) {
  const a = cryptoBySymbol(symbol)!;
  if (!(units > 0)) throw new Error('Enter an amount above zero.');
  mutate((u) => {
    addTx(u, {
      kind: 'crypto_deposit',
      title: `${a.symbol} deposit`,
      amount: 0,
      status: 'pending',
      completeAt: Date.now() + 6_000,
      crypto: { symbol: a.symbol, units },
      details: [
        ['Network', a.network],
        ['Confirmations', 'Sandbox confirms in about 6 seconds'],
      ],
    });
  });
}

export function depositAddress(symbol: string) {
  const email = db.session ?? 'guest';
  let h = 0;
  for (const c of email + symbol) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hex = (h.toString(16) + 'a9f3c2e1b7d4085f6').repeat(3);
  if (symbol === 'BTC') return 'bc1q' + hex.slice(0, 38);
  if (symbol === 'SOL') return '7Kn' + hex.toUpperCase().slice(0, 41);
  if (symbol === 'USDT') return 'TKn' + hex.slice(0, 31);
  return '0x' + hex.slice(0, 40);
}

const round8 = (n: number) => Math.round(n * 1e8) / 1e8;

// ---------------------------------------------------------------------------
// Bills

export function payBill(p: { kind: 'airtime' | 'data' | 'electricity' | 'cable' | 'betting'; provider: string; target: string; amount: number; plan?: string }) {
  const labels = { airtime: 'Airtime', data: 'Data', electricity: 'Electricity', cable: 'Cable TV', betting: 'Betting top-up' };
  if (p.kind === 'airtime' || p.kind === 'data') {
    if (!/^0?[789][01]\d{8}$/.test(p.target.replace(/\s/g, ''))) throw new Error('Enter a valid phone number.');
  } else if (p.target.trim().length < 6) throw new Error(p.kind === 'electricity' ? 'Enter the meter number.' : p.kind === 'cable' ? 'Enter the smartcard / IUC number.' : 'Enter your betting user ID.');
  if (p.kind === 'airtime' && p.amount < 50) throw new Error('Minimum airtime is ₦50.');
  if (p.kind === 'electricity' && p.amount < 1000) throw new Error('Minimum electricity purchase is ₦1,000.');
  let tx!: Tx;
  mutate((u) => {
    debit(u, p.amount);
    const details: [string, string][] = [
      ['Provider', p.provider],
      [p.kind === 'electricity' ? 'Meter' : p.kind === 'cable' ? 'Smartcard' : p.kind === 'betting' ? 'User ID' : 'Phone', p.target.trim()],
    ];
    if (p.plan) details.push(['Plan', p.plan]);
    if (p.kind === 'electricity') details.push(['Token', Array.from({ length: 5 }, () => String(Math.floor(1000 + Math.random() * 9000))).join('-')]);
    tx = addTx(u, { kind: p.kind, title: `${labels[p.kind]} · ${p.provider}`, amount: -p.amount, status: 'completed', details });
  });
  return tx;
}

export function rawState() {
  return db;
}

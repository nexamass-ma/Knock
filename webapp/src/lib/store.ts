// Knock web app data layer. Accounts are real (Supabase Auth) and each person's
// wallet is saved in Supabase and synced live across devices. Money movement is
// still sandbox: no bank or Daya call happens here. The function names mirror the
// operations the server will expose once 9PSB and Daya are connected.
import { useSyncExternalStore } from 'react';
import { bankName, brandById, cardTypeFactor, currencySymbols, eurUsd, tierRules } from './catalog';
import { buyRate, sellRate } from './rates';
import { sb } from './cloud';

export type TxStatus = 'pending' | 'completed' | 'failed';
export type TxKind =
  | 'deposit'
  | 'withdrawal'
  | 'giftcard_sell'
  | 'crypto_sell'
  | 'crypto_buy'
  | 'crypto_deposit'
  | 'usd_buy'
  | 'usd_sell'
  | 'usd_cashout'
  | 'usd_onramp'
  | 'usd_deposit'
  | 'usd_receive'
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
  usd?: number; // signed USD movement on the dollar balance
  deposit?: { state: DepositState; plan: [DepositState, number][]; credit: 'usd' | 'ngn' };
};

export type DepositState = 'RECEIVED' | 'PROCESSING' | 'REQUIRES_REVIEW' | 'COMPLETED' | 'FAILED';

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
  usd: number; // dollar balance, held as USDT/USDC
  autoNaira: boolean; // convert received USDT/USDC to Naira on arrival
  onramps: Onramp[];
  foreign: Partial<Record<'USD' | 'EUR', ForeignAccount>>;
  crypto?: Record<string, number>; // legacy sandbox field
  txs: Tx[];
  notices: Notice[];
  accountNumber: string;
  hideBalance: boolean;
};

type DB = { users: Record<string, User>; session: string | null };

// Two modes. Cloud (default): real accounts in Supabase Auth, the wallet saved to
// Supabase and kept live across devices with Realtime. Local: everything stays in
// this browser (offline demos and automated tests, "?sandbox=local").
export const mode: 'cloud' | 'local' = sb ? 'cloud' : 'local';
const KEY = 'knock.web.sandbox.v1';
const clientId = Math.random().toString(36).slice(2, 10);

function normalize(u: User): User {
  u.usd ??= round2((u.crypto?.USDT ?? 0) + (u.crypto?.USDC ?? 0));
  u.autoNaira ??= false;
  u.onramps ??= [];
  u.foreign ??= {};
  u.txs ??= [];
  u.notices ??= [];
  u.balance ??= 0;
  u.hideBalance ??= false;
  u.pin ??= null;
  return u;
}

function load(): DB {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw) as DB;
      for (const u of Object.values(d.users)) normalize(u);
      return d;
    }
  } catch {
    /* fall through to a fresh sandbox */
  }
  return { users: {}, session: null };
}

let db: DB = mode === 'local' ? load() : { users: {}, session: null };
let cur: User | null = null; // cloud mode: the signed-in person
let uid: string | null = null;
export type SessionState = 'loading' | 'out' | 'in';
let session: SessionState = mode === 'cloud' ? 'loading' : 'in';
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function commit() {
  db = { ...db };
  localStorage.setItem(KEY, JSON.stringify(db));
  emit();
}

// Keep every open tab in step: a change in one tab shows up in the others at once.
window.addEventListener('storage', (e) => {
  if (mode !== 'local' || e.key !== KEY) return;
  db = load();
  emit();
});

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

function current(): User | null {
  return mode === 'cloud' ? cur : db.session ? db.users[db.session] ?? null : null;
}

export function useMe(): User | null {
  return useSyncExternalStore(subscribe, current);
}

export function useSession(): SessionState {
  return useSyncExternalStore(subscribe, () => (mode === 'cloud' ? session : 'in'));
}

/** Saving state for the cloud wallet: shown as a small "Saving…" / "Offline" hint. */
let saveState: 'idle' | 'saving' | 'error' = 'idle';
export function useSaveState() {
  return useSyncExternalStore(subscribe, () => saveState);
}

function me(): User {
  const u = current();
  if (!u) throw new Error('You are signed out. Log in again.');
  return u;
}

function mutate(fn: (u: User) => void) {
  const u = { ...me() };
  fn(u);
  if (mode === 'cloud') {
    cur = u;
    emit();
    scheduleSave();
    return;
  }
  db.users = { ...db.users, [u.email]: u };
  commit();
}

// ---------------------------------------------------------------------------
// Cloud sync

let saveTimer: number | undefined;
let saving: Promise<void> | null = null;
function scheduleSave(delay = 250) {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void save(), delay);
}
async function save() {
  if (!sb || !cur || !uid) return;
  if (saving) await saving;
  const state = { ...cur } as Partial<User>;
  delete state.passwordHash;
  saveState = 'saving';
  emit();
  saving = (async () => {
    const { error } = await sb!.from('wallets').update({ state, writer: clientId }).eq('user_id', uid!);
    saveState = error ? 'error' : 'idle';
    emit();
    if (error) scheduleSave(4000);
  })();
  await saving;
  saving = null;
}
window.addEventListener('beforeunload', () => {
  if (saveTimer && saveState !== 'idle') void save();
});

let channel: ReturnType<NonNullable<typeof sb>['channel']> | null = null;

async function openSession(userId: string, email: string) {
  if (!sb) return;
  uid = userId;
  const [{ data: p, error: pe }, { data: w, error: we }] = await Promise.all([
    sb.from('profiles').select('name, phone, account_number, tier, created_at').eq('id', userId).single(),
    sb.from('wallets').select('state').eq('user_id', userId).single(),
  ]);
  if (pe || we || !p || !w) throw new Error('Could not load your account. Check your connection and try again.');
  const st = (w.state ?? {}) as Partial<User>;
  const fresh = !st.createdAt;
  const u = normalize({
    ...(fresh ? blankUser() : (st as User)),
    name: p.name,
    email,
    phone: p.phone,
    tier: p.tier,
    accountNumber: p.account_number,
    createdAt: st.createdAt ?? new Date(p.created_at).getTime(),
    passwordHash: '',
  });
  cur = u;
  session = 'in';
  emit();
  if (fresh) await save();

  channel?.unsubscribe();
  channel = sb
    .channel('wallet-' + userId)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'wallets', filter: `user_id=eq.${userId}` }, (msg) => {
      const row = msg.new as { state: User; writer: string | null };
      if (!cur || row.writer === clientId) return;
      // Another device changed the wallet: show it here right away.
      cur = normalize({ ...row.state, email: cur.email, passwordHash: '' });
      emit();
    })
    .subscribe();
}

function closeSession() {
  channel?.unsubscribe();
  channel = null;
  cur = null;
  uid = null;
  session = 'out';
  emit();
}

if (sb) {
  sb.auth.getSession().then(async ({ data }) => {
    const s = data.session;
    if (!s) return closeSession();
    try {
      await openSession(s.user.id, s.user.email ?? '');
    } catch {
      closeSession();
    }
  });
  sb.auth.onAuthStateChange((ev, s) => {
    if (ev === 'SIGNED_OUT') closeSession();
    else if (ev === 'TOKEN_REFRESHED' && s && !cur) void openSession(s.user.id, s.user.email ?? '').catch(() => undefined);
  });
}

const rid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10)}`;
const ref = () => 'KNK' + Date.now().toString(36).toUpperCase().slice(-6) + Math.random().toString(36).slice(2, 5).toUpperCase();

async function hash(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('knock-sandbox:' + s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

export const usd = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const truncCents = (n: number) => Math.floor(n * 100 + 1e-6) / 100;

export const naira = (n: number, dp = 2) =>
  '₦' + n.toLocaleString('en-NG', { minimumFractionDigits: dp, maximumFractionDigits: dp });

// ---------------------------------------------------------------------------
// Auth

function blankUser(): User {
  return {
    name: '',
    email: '',
    phone: '',
    passwordHash: '',
    pin: null,
    tier: 1,
    createdAt: Date.now(),
    balance: 0,
    usd: 0,
    autoNaira: false,
    onramps: [],
    foreign: {},
    txs: [],
    notices: [
      {
        id: rid('ntc'),
        title: 'Welcome to Knock',
        body: 'Your permanent Naira account number is ready. Transfer from any bank to fund it.',
        at: Date.now(),
        read: false,
      },
    ],
    accountNumber: '50' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'),
    hideBalance: false,
  };
}

function checkSignup(input: { name: string; email: string; phone: string; password: string }) {
  const email = input.email.trim().toLowerCase();
  if (!input.name.trim()) throw new Error('Enter your full name.');
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter a valid email address.');
  if (!/^0?[789][01]\d{8}$/.test(input.phone.replace(/\s/g, ''))) throw new Error('Enter a valid Nigerian phone number.');
  if (input.password.length < 8) throw new Error('Use at least 8 characters for your password.');
  return email;
}

export async function signUp(input: { name: string; email: string; phone: string; password: string }) {
  const email = checkSignup(input);
  if (sb) {
    const { error } = await sb.functions.invoke('knock-signup', { body: { ...input, email } });
    if (error) {
      let msg = 'Could not create your account. Check your connection and try again.';
      try {
        const b = await (error as { context?: Response }).context?.json();
        if (b?.error) msg = b.error;
      } catch {
        /* keep the default message */
      }
      throw new Error(msg);
    }
    return logIn(email, input.password);
  }
  if (db.users[email]) throw new Error('An account with this email already exists. Log in instead.');
  const u: User = { ...blankUser(), name: input.name.trim(), email, phone: input.phone.replace(/\s/g, ''), passwordHash: await hash(input.password) };
  db.users = { ...db.users, [email]: u };
  db.session = email;
  commit();
}

export async function logIn(emailRaw: string, password: string) {
  const email = emailRaw.trim().toLowerCase();
  if (sb) {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error || !data.user) throw new Error(/invalid|credentials/i.test(error?.message ?? '') ? 'Email or password is not correct.' : 'Could not log in. Check your connection and try again.');
    await openSession(data.user.id, data.user.email ?? email);
    return;
  }
  const u = db.users[email];
  if (!u || u.passwordHash !== (await hash(password))) throw new Error('Email or password is not correct.');
  db.session = email;
  commit();
}

export function logOut() {
  if (sb) {
    clearTimeout(saveTimer);
    void sb.auth.signOut();
    closeSession();
    return;
  }
  db.session = null;
  commit();
}

const pinKey = (pin: string) => hash('pin:' + (uid ?? me().email) + ':' + pin).then((h) => 'h:' + h);

export async function setPin(pin: string) {
  if (!/^\d{4}$/.test(pin)) throw new Error('Your PIN must be 4 digits.');
  const h = await pinKey(pin);
  mutate((u) => (u.pin = h));
}

/** The PIN is stored only as a salted hash. */
export async function checkPin(pin: string) {
  const stored = me().pin;
  if (!stored) return false;
  return stored.startsWith('h:') ? stored === (await pinKey(pin)) : stored === pin;
}

export function toggleHideBalance() {
  mutate((u) => (u.hideBalance = !u.hideBalance));
}

export function markNoticesRead() {
  mutate((u) => (u.notices = u.notices.map((n) => ({ ...n, read: true }))));
}

export async function verifyIdentity(bvn: string, nin: string) {
  if (!/^\d{11}$/.test(bvn)) throw new Error('Your BVN is 11 digits.');
  if (!/^\d{11}$/.test(nin)) throw new Error('Your NIN is 11 digits.');
  if (sb) {
    const { error } = await sb.rpc('sandbox_verify_identity', { bvn, nin });
    if (error) throw new Error(error.message || 'Could not verify you right now. Try again.');
  }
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

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/** Settles pending sandbox items whose time has come (card reviews, deposits moving through their states, expired transfer accounts). */
export function tick() {
  const u = current();
  if (!u) return;
  const now = Date.now();
  const due = (t: Tx) =>
    t.status === 'pending' &&
    ((t.deposit && t.deposit.plan.some(([st, at]) => at <= now && rank(st) > rank(t.deposit!.state))) || (!t.deposit && t.completeAt && t.completeAt <= now));
  const expired = u.onramps.some((o) => o.status === 'ACTIVE' && o.expiresAt <= now);
  if (!u.txs.some(due) && !expired) return;
  mutate((x) => {
    x.onramps = x.onramps.map((o) => (o.status === 'ACTIVE' && o.expiresAt <= now ? { ...o, status: 'EXPIRED' } : o));
    x.txs = x.txs.map((t) => {
      if (!due(t)) return t;
      if (t.deposit) {
        const state = [...t.deposit.plan].reverse().find(([, at]) => at <= now)![0];
        const next: Tx = { ...t, deposit: { ...t.deposit, state } };
        if (state === 'COMPLETED') {
          next.status = 'completed';
          if (t.deposit.credit === 'ngn') {
            const ngn = round2((t.usd ?? 0) * sellRate());
            next.amount = ngn;
            next.usd = undefined;
            next.details = [...t.details, ['Naira credited', naira(ngn)]];
            x.balance = round2(x.balance + ngn);
            notify(x, t.title, `${naira(ngn)} is in your Naira balance.`);
          } else {
            x.usd = round2(x.usd + (t.usd ?? 0));
            notify(x, t.title, `${usd(t.usd ?? 0)} is in your dollar balance.`);
          }
        } else if (state === 'FAILED') {
          next.status = 'failed';
          notify(x, `${t.title}: failed`, 'Nothing was credited. Contact support if money left your account.');
        } else if (state === 'REQUIRES_REVIEW') {
          notify(x, `${t.title}: on hold`, 'We are checking this deposit. We will credit it once the check clears.');
        }
        return next;
      }
      const done = { ...t, status: 'completed' as const };
      x.balance = round2(x.balance + t.amount);
      notify(x, t.title + ' paid', `${naira(t.amount)} is in your balance.`);
      return done;
    });
  });
}

const rank = (s: DepositState) => ['RECEIVED', 'PROCESSING', 'REQUIRES_REVIEW', 'COMPLETED', 'FAILED'].indexOf(s);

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
// Dollars (Daya in production: USDT/USDC held for the customer, NGN in and out)
//
// Every function here maps to a call in the PR #8 customer API:
//   dollarQuote          -> GET /v1/crypto/onramps/quote, GET /v1/crypto/offramps/quote
//   buyDollars           -> convert from the Naira wallet at a locked rate
//   sellDollars          -> sell for Naira. How the Naira reaches the customer is
//                           still Chanor's decision (Daya NGN payout vs Knock's 9PSB
//                           wallet), so the destination is one switch: SELL_PAYOUT.
//   createOnramp         -> POST /v1/crypto/onramps (temporary NGN account)
//   receiveAddress       -> POST /v1/crypto/addresses (permanent, per asset and chain)
//   simulate*            -> POST /v1/sandbox/deposits {scenario}
// Deposits move RECEIVED -> PROCESSING -> COMPLETED / REQUIRES_REVIEW / FAILED, and
// the balance is credited only on COMPLETED, with the customer amount.

export type Quote = { id: string; side: 'buy' | 'sell'; rate: number; ngn: number; usd: number; fee: number; expiresAt: number };

const quoteSeconds = 30;

/** Locked-rate preview. `amount` is NGN for buy and USD for sell. */
export function dollarQuote(side: 'buy' | 'sell', amount: number): Quote {
  const rate = side === 'buy' ? buyRate() : sellRate();
  const fee = 0; // Knock's own fee: decision pending (Daya developer_fee vs Knock schedule).
  const ngn = side === 'buy' ? amount : round2(amount * rate);
  const usd = side === 'buy' ? truncCents(amount / rate) : amount;
  return { id: rid('rate'), side, rate, ngn, usd, fee, expiresAt: Date.now() + quoteSeconds * 1000 };
}

function checkQuote(q: Quote) {
  if (Date.now() > q.expiresAt) throw new Error('That rate has expired. Get a new rate and try again.');
}

export function buyDollars(q: Quote) {
  checkQuote(q);
  if (q.ngn < 1000) throw new Error('The minimum is ₦1,000.');
  let tx!: Tx;
  mutate((u) => {
    debit(u, q.ngn);
    u.usd = round2(u.usd + q.usd);
    tx = addTx(u, {
      kind: 'usd_buy',
      title: 'Bought dollars',
      amount: -q.ngn,
      usd: q.usd,
      status: 'completed',
      details: [
        ['You paid', naira(q.ngn)],
        ['You got', usd(q.usd)],
        ['Rate', `${naira(q.rate)} per $1`],
        ['Fee', naira(q.fee)],
      ],
    });
  });
  return tx;
}

/** Where sell proceeds go. Change here once the payout decision is made. */
export const SELL_PAYOUT: 'naira_balance' | 'bank' = 'naira_balance';

export function sellDollars(q: Quote, to?: { bank: string; account: string }) {
  checkQuote(q);
  if (q.usd < 1) throw new Error('The minimum is $1.');
  let tx!: Tx;
  mutate((u) => {
    if (u.usd + 1e-9 < q.usd) throw new Error(`Not enough dollars. You have ${usd(u.usd)}.`);
    if (to) {
      if (!tierRules[u.tier]?.canWithdraw) throw new Error('Verify your BVN and NIN (Tier 2) to cash out to a bank.');
      if (!/^\d{10}$/.test(to.account)) throw new Error('Account numbers are 10 digits.');
    }
    u.usd = round2(u.usd - q.usd);
    tx = addTx(u, {
      kind: to ? 'usd_cashout' : 'usd_sell',
      title: to ? `Cash out to ${bankName(to.bank)}` : 'Sold dollars',
      amount: to ? 0 : q.ngn,
      usd: -q.usd,
      status: 'completed',
      details: [
        ['You sold', usd(q.usd)],
        [to ? 'Sent to bank' : 'You got', naira(q.ngn)],
        ['Rate', `${naira(q.rate)} per $1`],
        ...(to ? ([['Bank', `${bankName(to.bank)} · ${to.account}`]] as [string, string][]) : []),
      ],
    });
  });
  return tx;
}

// --- Buy by bank transfer (temporary Naira account with a fresh rate) ------

export type Onramp = {
  id: string;
  asset: 'USDT' | 'USDC';
  requestNgn: number;
  payNgn: number; // Daya's response amount, shown verbatim (includes the collection charge)
  usd: number;
  rate: number;
  bank: string;
  accountNumber: string;
  accountName: string;
  status: 'ACTIVE' | 'PAID' | 'EXPIRED';
  expiresAt: number;
  at: number;
  txId?: string;
};

export function createOnramp(amountNgn: number, asset: 'USDT' | 'USDC') {
  if (!(amountNgn >= 5000)) throw new Error('The minimum for a bank transfer buy is ₦5,000.');
  if (amountNgn > 5_000_000) throw new Error('The maximum for one transfer is ₦5,000,000.');
  const charge = Math.min(Math.round(amountNgn * 0.005), 1000);
  let o!: Onramp;
  mutate((u) => {
    o = {
      id: rid('onr'),
      asset,
      requestNgn: amountNgn,
      payNgn: amountNgn + charge,
      usd: truncCents(amountNgn / buyRate()),
      rate: buyRate(),
      bank: 'Sandbox Bank',
      accountNumber: '99' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'),
      accountName: `KNOCK / ${u.name.toUpperCase()}`,
      status: 'ACTIVE',
      expiresAt: Date.now() + 30 * 60_000,
      at: Date.now(),
    };
    u.onramps = [o, ...u.onramps].slice(0, 20);
  });
  return o;
}

export function cancelOnramp(id: string) {
  mutate((u) => (u.onramps = u.onramps.map((o) => (o.id === id && o.status === 'ACTIVE' ? { ...o, status: 'EXPIRED' } : o))));
}

export type Scenario = 'COMPLETED' | 'REQUIRES_REVIEW' | 'FAILED';

function plan(scenario: Scenario): [DepositState, number][] {
  const now = Date.now();
  return [
    ['RECEIVED', now],
    ['PROCESSING', now + 3000],
    [scenario, now + 7000],
  ];
}

export function simulateOnrampPayment(id: string, scenario: Scenario = 'COMPLETED') {
  let tx!: Tx;
  mutate((u) => {
    const o = u.onramps.find((x) => x.id === id);
    if (!o || o.status !== 'ACTIVE' || Date.now() > o.expiresAt) throw new Error('This account has closed. Start a new buy.');
    tx = addTx(u, {
      kind: 'usd_onramp',
      title: `Bought ${o.asset} by transfer`,
      amount: 0,
      usd: o.usd,
      status: 'pending',
      deposit: { state: 'RECEIVED', plan: plan(scenario), credit: 'usd' },
      details: [
        ['You sent', naira(o.payNgn)],
        ['You get', usd(o.usd)],
        ['Rate', `${naira(o.rate)} per $1`],
        ['Paid into', `${o.accountNumber} · ${o.bank}`],
      ],
    });
    u.onramps = u.onramps.map((x) => (x.id === id ? { ...x, status: 'PAID', txId: tx.id } : x));
  });
  return tx;
}

// --- Receive USDT / USDC -----------------------------------------------------

export const stableChains: Record<'USDT' | 'USDC', string[]> = {
  USDC: ['Ethereum', 'Base'],
  USDT: ['Tron', 'Ethereum'],
};

export function receiveAddress(asset: string, chain: string) {
  const email = uid ?? db.session ?? 'guest';
  let h = 0;
  for (const c of email + asset + chain) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hex = (h.toString(16) + 'a9f3c2e1b7d4085f6').repeat(3);
  return chain === 'Tron' ? 'TKn' + hex.slice(0, 31) : '0x' + hex.slice(0, 40);
}

export function setAutoNaira(on: boolean) {
  mutate((u) => (u.autoNaira = on));
}

export function simulateStableDeposit(asset: 'USDT' | 'USDC', chain: string, amount: number, scenario: Scenario = 'COMPLETED') {
  if (!(amount >= 1)) throw new Error('Send at least $1.');
  mutate((u) => {
    const toNaira = u.autoNaira;
    addTx(u, {
      kind: 'usd_deposit',
      title: `${asset} received${toNaira ? ' as Naira' : ''}`,
      amount: 0,
      usd: amount,
      status: 'pending',
      deposit: { state: 'RECEIVED', plan: plan(scenario), credit: toNaira ? 'ngn' : 'usd' },
      details: [
        ['Asset', `${asset} on ${chain}`],
        ['Amount', usd(amount)],
        ...(toNaira ? ([['Converts at', `${naira(sellRate())} per $1`]] as [string, string][]) : []),
      ],
    });
  });
}

// --- USD and EUR receiving accounts (verified users) ------------------------

export type ForeignAccount = { currency: 'USD' | 'EUR'; rows: [string, string][]; at: number };

export function openForeignAccount(currency: 'USD' | 'EUR') {
  mutate((u) => {
    if (u.tier < 2) throw new Error('Verify your BVN and NIN (Tier 2) to open a USD or EUR account.');
    if (u.foreign[currency]) return;
    const n = String(Math.floor(Math.random() * 1e10)).padStart(10, '0');
    const rows: [string, string][] =
      currency === 'USD'
        ? [
            ['Account name', u.name],
            ['Account number', n],
            ['Routing number (ACH)', '110000000'],
            ['Bank', 'Sandbox Bank, N.A.'],
            ['Account type', 'Checking'],
          ]
        : [
            ['Account name', u.name],
            ['IBAN', `GB00 SAND ${n.slice(0, 4)} ${n.slice(4, 8)} ${n.slice(8)}00 00`],
            ['BIC / SWIFT', 'SANDGB2L'],
            ['Bank', 'Sandbox Bank Europe'],
          ];
    u.foreign = { ...u.foreign, [currency]: { currency, rows, at: Date.now() } };
    notify(u, `Your ${currency} account is ready`, `Share it to get paid in ${currency}. Money lands in your dollar balance.`, true);
  });
}

export function simulateForeignPayment(currency: 'USD' | 'EUR', amount: number) {
  if (!(amount >= 1)) throw new Error('Enter at least 1.');
  const credit = currency === 'EUR' ? truncCents(amount * eurUsd) : amount;
  mutate((u) => {
    if (!u.foreign[currency]) throw new Error(`Open your ${currency} account first.`);
    addTx(u, {
      kind: 'usd_receive',
      title: `${currency} payment received`,
      amount: 0,
      usd: credit,
      status: 'pending',
      deposit: { state: 'RECEIVED', plan: plan('COMPLETED'), credit: 'usd' },
      details: [
        ['From', 'Sandbox Payer Inc.'],
        ['Amount', `${currencySymbols[currency]}${amount.toFixed(2)}`],
        ...(currency === 'EUR' ? ([['Converted at', `$${eurUsd} per €1`]] as [string, string][]) : []),
        ['You get', usd(credit)],
      ],
    });
  });
}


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
  return mode === 'cloud' ? { me: cur } : db;
}

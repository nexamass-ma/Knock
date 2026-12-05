// Knock web app data layer. Accounts are real (Supabase Auth) and each person's
// wallet is saved in Supabase and synced live across devices. Money movement is
// still sandbox: no bank or Daya call happens here. The function names mirror the
// operations the server will expose once 9PSB and Daya are connected.
import { useSyncExternalStore } from 'react';
import { bankName, currencySymbols, eurUsd, tierRules } from './catalog';
import { buyRate, sellRate } from './rates';
import { sb } from './cloud';
import { Assessment, cancelHeldRpc, cleanError, Dest, errorCode, freezeAccount, needsMfa, passkeySignIn, pingDevice, recordLogin, setWhitelistOnly, unfreezeAccount, verifyLoginCode, confirmPassword } from './security';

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
  | 'gift_send'
  | 'transfer_out'
  | 'transfer_in'
  | 'reward'
  | 'usd_send';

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
  /** Where a withdrawal went; the server checks it against saved addresses. */
  dest?: Dest;
  /** Held by a security check: the money is reserved until staff release it or the person cancels. */
  hold?: boolean;
  holdRules?: string[];
  cancelled?: boolean;
  released?: boolean;
  /** On-chain details for USDT/USDC deposits and sends. */
  onchain?: OnChain;
};

export type OnChain = { asset: string; network: string; hash: string; from?: string; to?: string; required: number; sandbox: boolean };

const explorers: Record<string, string> = { Tron: 'https://tronscan.org/#/transaction/', Ethereum: 'https://etherscan.io/tx/', Base: 'https://basescan.org/tx/' };
/** A link to the block explorer, only for real (non-sandbox) hashes. */
export const explorerUrl = (c: OnChain) => (c.sandbox ? null : (explorers[c.network] ?? '') + c.hash || null);
const confirmationsNeeded: Record<string, number> = { Tron: 20, Ethereum: 12, Base: 10 };
function fakeHash(chain: string) {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return chain === 'Tron' ? hex : '0x' + hex;
}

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
  referralCode?: string;
  beneficiaries?: Beneficiary[];
  alerts?: RateAlert[];
  disputes?: Dispute[];
  kyc3?: { address: string; city: string; state: string; doc: string; status: 'review' | 'approved'; at: number };
  /** Set by the server when the person freezes their account. */
  frozenAt?: number | null;
  /** Bank withdrawals only to saved accounts. */
  whitelistOnly?: boolean;
  pinFails?: number;
  pinLockedUntil?: number;
};

export type Beneficiary = { id: string; kind: 'knock' | 'bank'; name: string; account: string; bank?: string };
export type RateAlert = { id: string; side: 'buy' | 'sell'; dir: 'below' | 'above'; rate: number; at: number; firedAt?: number };
export type Dispute = { id: string; txId: string; reason: string; details: string; status: 'open' | 'resolved'; at: number };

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
export type SessionState = 'loading' | 'out' | 'mfa' | 'in';
let recovering = false;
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
    if (error) {
      const code = errorCode(error.message);
      if (code === 'signed_out') return forcedOut('This device was signed out from another device.');
      if (code === 'mfa') {
        session = 'mfa';
        emit();
        return;
      }
      if (code) {
        // The server refused the change (frozen account, unsaved address...): show it and reload the true wallet.
        say(cleanError(error.message));
        saveState = 'idle';
        if (uid && cur) void openSession(uid, cur.email).catch(() => undefined);
        return;
      }
      scheduleSave(4000);
    }
  })();
  await saving;
  saving = null;
}
window.addEventListener('beforeunload', () => {
  if (saveTimer && saveState !== 'idle') void save();
});

let channel: ReturnType<NonNullable<typeof sb>['channel']> | null = null;

/** Shows a short message in the app (the toast host listens for this event). */
export function say(msg: string) {
  window.dispatchEvent(new CustomEvent('knock-toast', { detail: msg }));
}

let signedOutReason = '';
export const takeSignedOutReason = () => {
  const r = signedOutReason;
  signedOutReason = '';
  return r;
};
function forcedOut(reason: string) {
  signedOutReason = reason;
  clearTimeout(saveTimer);
  void sb?.auth.signOut({ scope: 'local' });
  closeSession();
  say(reason);
}

// Every minute (and when the app comes back to the front) ask the server whether
// this device was signed out from another device.
let pingTimer: number | undefined;
function startPing() {
  clearInterval(pingTimer);
  const ping = async () => {
    if (session !== 'in') return;
    if (await pingDevice()) forcedOut('This device was signed out from another device.');
  };
  pingTimer = window.setInterval(ping, 60_000);
  void ping();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && session === 'in' && sb) void pingDevice().then((r) => r && forcedOut('This device was signed out from another device.'));
});

async function openSession(userId: string, email: string) {
  if (!sb) return;
  uid = userId;
  const [{ data: p, error: pe }, { data: w, error: we }] = await Promise.all([
    sb.from('profiles').select('name, phone, account_number, tier, created_at, referral_code').eq('id', userId).single(),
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
    referralCode: p.referral_code,
    createdAt: st.createdAt ?? new Date(p.created_at).getTime(),
    passwordHash: '',
  });
  cur = u;
  session = 'in';
  emit();
  startPing();
  if (fresh) await save();
  void loadRewards();

  channel?.unsubscribe();
  channel = sb
    .channel('wallet-' + userId)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'wallets', filter: `user_id=eq.${userId}` }, (msg) => {
      const row = msg.new as { state: User; writer: string | null };
      if (!cur || row.writer === clientId) return;
      // Another device changed the wallet: show it here right away.
      cur = normalize({ ...row.state, name: cur.name, phone: cur.phone, email: cur.email, referralCode: cur.referralCode, passwordHash: '' });
      emit();
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'rewards', filter: `user_id=eq.${userId}` }, (msg) => {
      const r = msg.new as { note: string; amount: number };
      void loadRewards();
      if (cur) mutate((x) => notify(x, `You earned ${naira(r.amount, 0)}`, r.note));
    })
    .subscribe();
}

function closeSession() {
  clearInterval(pingTimer);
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
      if (await needsMfa()) {
        pendingMfa = { id: s.user.id, email: s.user.email ?? '' };
        session = 'mfa';
        return emit();
      }
      await openSession(s.user.id, s.user.email ?? '');
    } catch {
      closeSession();
    }
  });
  sb.auth.onAuthStateChange((ev, s) => {
    if (ev === 'PASSWORD_RECOVERY') {
      recovering = true;
      emit();
      if (s && !cur) void openSession(s.user.id, s.user.email ?? '').catch(() => undefined);
      return;
    }
    if (ev === 'SIGNED_OUT') closeSession();
    else if (ev === 'TOKEN_REFRESHED' && s && !cur && session !== 'mfa') void openSession(s.user.id, s.user.email ?? '').catch(() => undefined);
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

export async function signUp(input: { name: string; email: string; phone: string; password: string; ref?: string }) {
  const email = checkSignup(input);
  if (sb) {
    const ref = (() => {
      try {
        return localStorage.getItem('knock.ref') ?? '';
      } catch {
        return '';
      }
    })();
    const { error } = await sb.functions.invoke('knock-signup', { body: { ...input, email, ref: input.ref ?? ref } });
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
    await recordLogin('password');
    await afterFirstFactor(data.user.id, data.user.email ?? email);
    return;
  }
  const u = db.users[email];
  if (!u || u.passwordHash !== (await hash(password))) throw new Error('Email or password is not correct.');
  db.session = email;
  commit();
}

// Two-step login: after the password or passkey, the authenticator code if the person turned it on.
let pendingMfa: { id: string; email: string } | null = null;
async function afterFirstFactor(id: string, email: string) {
  if (await needsMfa()) {
    pendingMfa = { id, email };
    session = 'mfa';
    emit();
    return;
  }
  await openSession(id, email);
}

export async function completeMfa(code: string) {
  await verifyLoginCode(code);
  const p = pendingMfa ?? (cur && uid ? { id: uid, email: cur.email } : null);
  if (!p) throw new Error('Log in again.');
  pendingMfa = null;
  await openSession(p.id, p.email);
}

export async function logInWithPasskey() {
  const user = await passkeySignIn();
  await recordLogin('passkey');
  await afterFirstFactor(user.id, user.email ?? '');
}

/** "Lost your phone?": signs in, freezes the account, signs out every device. Works without the app's PIN. */
export async function emergencyFreeze(emailRaw: string, password: string) {
  if (!sb) throw new Error('This needs the online version of Knock.');
  const email = emailRaw.trim().toLowerCase();
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error(/invalid|credentials/i.test(error.message) ? 'Email or password is not correct.' : 'Could not reach Knock. Check your connection and try again.');
  try {
    await recordLogin('password');
    await freezeAccount('Frozen from the login screen');
  } finally {
    await sb.auth.signOut({ scope: 'global' });
    closeSession();
  }
}

// ---------------------------------------------------------------------------
// Account freeze

export async function freeze(reason = '') {
  if (sb) {
    clearTimeout(saveTimer);
    await save();
    await freezeAccount(reason);
    return;
  }
  mutate((u) => {
    u.frozenAt = Date.now();
    notify(u, 'Your account is frozen', 'Nothing can leave your account. Money can still come in.');
  });
}

/** Unfreezing needs the password again (and the authenticator code when two-step login is on). */
export async function unfreeze(password: string, totp?: string) {
  const u = me();
  if (sb) {
    await confirmPassword(u.email, password);
    if (await needsMfa()) {
      if (!totp) throw new Error('NEED_TOTP');
      await verifyLoginCode(totp);
    }
    await recordLogin('password');
    await unfreezeAccount();
    return;
  }
  if (u.passwordHash !== (await hash(password))) throw new Error('Your password is not correct.');
  mutate((x) => {
    x.frozenAt = null;
    notify(x, 'Your account is unfrozen', 'You can send and withdraw again.');
  });
}

export async function setSavedOnly(on: boolean, password?: string) {
  const u = me();
  if (sb) {
    if (!on) {
      if (!password) throw new Error('Enter your password.');
      await confirmPassword(u.email, password);
      await recordLogin('password');
    }
    await setWhitelistOnly(on);
    return;
  }
  if (!on && u.passwordHash !== (await hash(password ?? ''))) throw new Error('Your password is not correct.');
  mutate((x) => (x.whitelistOnly = on));
}

/** Cancels a withdrawal held by a security check; the money comes back. */
export async function cancelHeld(txId: string) {
  if (sb && uid) {
    clearTimeout(saveTimer);
    await save();
    const st = await cancelHeldRpc(txId);
    const u = me();
    cur = normalize({ ...(st as User), name: u.name, phone: u.phone, email: u.email, referralCode: u.referralCode, passwordHash: '' });
    emit();
    return;
  }
  mutate((u) => {
    u.txs = u.txs.map((t) => {
      if (t.id !== txId || !t.hold || t.status !== 'pending') return t;
      u.balance = round2(u.balance - t.amount);
      if (t.usd && t.usd < 0) u.usd = round2(u.usd - t.usd);
      return { ...t, status: 'failed', hold: false, cancelled: true };
    });
  });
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

const PIN_TRIES = 5;
const PIN_LOCK_MIN = 30;

/** Minutes left on a PIN lock (after 5 wrong tries), or 0. */
export function pinLockedFor(u: User | null = current()) {
  const until = u?.pinLockedUntil ?? 0;
  return until > Date.now() ? Math.ceil((until - Date.now()) / 60_000) : 0;
}

/** The PIN is stored only as a salted hash. Five wrong tries lock it for 30 minutes. */
export async function checkPin(pin: string) {
  const u = me();
  const stored = u.pin;
  if (!stored) return false;
  if (pinLockedFor(u)) throw new Error(`Too many wrong PINs. Try again in ${pinLockedFor(u)} min.`);
  const ok = stored.startsWith('h:') ? stored === (await pinKey(pin)) : stored === pin;
  if (ok) {
    if (u.pinFails) mutate((x) => (x.pinFails = 0));
    return true;
  }
  const fails = (u.pinFails ?? 0) + 1;
  mutate((x) => {
    x.pinFails = fails >= PIN_TRIES ? 0 : fails;
    if (fails >= PIN_TRIES) {
      x.pinLockedUntil = Date.now() + PIN_LOCK_MIN * 60_000;
      notify(x, 'PIN locked for 30 minutes', 'Someone entered the wrong PIN 5 times. If it was not you, freeze your account in Me > Security.');
    }
  });
  if (fails >= PIN_TRIES) throw new Error(`Too many wrong PINs. Your PIN is locked for ${PIN_LOCK_MIN} minutes.`);
  return false;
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
  if (t.status === 'completed' || t.hold) u.balance = round2(u.balance + t.amount);
  return t;
}

function debit(u: User, amount: number) {
  if (u.frozenAt) throw new Error('Your account is frozen. Unfreeze it in Me > Security to send money.');
  if (amount <= 0) throw new Error('Enter an amount above zero.');
  if (u.balance < amount) throw new Error(`Not enough balance. You have ${naira(u.balance)}.`);
  checkLimit(u, amount);
}

/** Money out today (Naira), for the tier's daily limit. */
export function spentToday(u: User) {
  const d0 = new Date();
  d0.setHours(0, 0, 0, 0);
  return u.txs.filter((t) => t.at >= d0.getTime() && t.amount < 0 && t.status !== 'failed').reduce((s, t) => s - t.amount, 0);
}

function checkLimit(u: User, amount: number) {
  const rule = tierRules[u.tier];
  if (!rule) return;
  const left = rule.daily - spentToday(u);
  if (amount > left)
    throw new Error(
      left <= 0
        ? `You've reached today's Tier ${u.tier} limit of ${naira(rule.daily, 0)}. ${u.tier < 3 ? 'Verify to a higher tier to raise it.' : 'It resets at midnight.'}`
        : `That's over your daily limit. You can send ${naira(left)} more today on Tier ${u.tier}.`,
    );
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/** Settles pending sandbox items whose time has come (card reviews, deposits moving through their states, expired transfer accounts). */
export function tick() {
  const u = current();
  if (!u) return;
  void approveTier3IfDue(u);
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
            notify(x, t.title, `${naira(ngn)} is in your Naira balance.${t.onchain ? ` Tx ${t.onchain.hash.slice(0, 10)}…${t.onchain.hash.slice(-6)} on ${t.onchain.network}.` : ''}`);
          } else {
            x.usd = round2(x.usd + (t.usd ?? 0));
            notify(x, t.title, `${usd(t.usd ?? 0)} is in your dollar balance.${t.onchain ? ` Tx ${t.onchain.hash.slice(0, 10)}…${t.onchain.hash.slice(-6)}, ${t.onchain.required} confirmations on ${t.onchain.network}.` : ''}`);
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

/** Status fields for a withdrawal, given the server's risk check. */
function checked(a?: Assessment): { status: TxStatus; hold?: boolean; holdRules?: string[] } {
  if (a?.action === 'block') throw new Error(a.message ?? 'This payment is not allowed.');
  return a?.action === 'hold' ? { status: 'pending', hold: true, holdRules: a.rules } : { status: 'completed' };
}

export function withdraw(bank: string, account: string, amount: number, a?: Assessment) {
  let tx!: Tx;
  mutate((u) => {
    if (!tierRules[u.tier]?.canWithdraw) throw new Error('Verify your BVN and NIN (Tier 2) to withdraw.');
    if (!/^\d{10}$/.test(account)) throw new Error('Account numbers are 10 digits.');
    debit(u, amount);
    tx = addTx(u, {
      kind: 'withdrawal',
      title: `To ${bankName(bank)}`,
      amount: -amount,
      ...checked(a),
      dest: { type: 'bank', bank, account },
      details: [
        ['Bank', bankName(bank)],
        ['Account', account],
        ['Account name', u.name.toUpperCase() + ' (sandbox)'],
        ['Fee', naira(0)],
      ],
    });
  });
  return tx;
}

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

export function sellDollars(q: Quote, to?: { bank: string; account: string }, a?: Assessment) {
  checkQuote(q);
  if (q.usd < 1) throw new Error('The minimum is $1.');
  let tx!: Tx;
  mutate((u) => {
    if (u.frozenAt) throw new Error('Your account is frozen. Unfreeze it in Me > Security to send money.');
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
      ...(to ? { ...checked(a), dest: { type: 'bank' as const, bank: to.bank, account: to.account } } : { status: 'completed' as const }),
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
    const onchain: OnChain = { asset, network: chain, hash: fakeHash(chain), from: chain === 'Tron' ? 'T' + fakeHash('Tron').slice(0, 33) : '0x' + fakeHash('Tron').slice(0, 40), to: receiveAddress(asset, chain), required: confirmationsNeeded[chain] ?? 12, sandbox: true };
    addTx(u, {
      kind: 'usd_deposit',
      onchain,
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

// --- Send USDT / USDC to a saved (whitelisted) address -----------------------

/** Network fee per send. Sandbox estimate until Daya confirms its transfer fees. */
export const sendFeeUsd: Record<string, number> = { Tron: 1, Ethereum: 3, Base: 0.5 };

export function sendStable(p: { asset: 'USDT' | 'USDC'; chain: string; address: string; label: string; amount: number }, a?: Assessment) {
  const fee = sendFeeUsd[p.chain] ?? 1;
  if (!(p.amount >= 5)) throw new Error('The minimum send is $5.');
  let tx!: Tx;
  mutate((u) => {
    if (u.frozenAt) throw new Error('Your account is frozen. Unfreeze it in Me > Security to send money.');
    if (!tierRules[u.tier]?.canWithdraw) throw new Error('Verify your BVN and NIN (Tier 2) to send crypto out.');
    const total = round2(p.amount + fee);
    if (u.usd + 1e-9 < total) throw new Error(`Not enough dollars. You need ${usd(total)} including the ${usd(fee)} network fee.`);
    const st = checked(a);
    u.usd = round2(u.usd - total);
    tx = addTx(u, {
      kind: 'usd_send',
      title: `Sent ${p.asset} to ${p.label || p.address.slice(0, 8) + '…'}`,
      amount: 0,
      usd: -total,
      ...st,
      dest: { type: 'crypto', asset: p.asset, chain: p.chain, address: p.address },
      onchain: { asset: p.asset, network: p.chain, hash: fakeHash(p.chain), to: p.address, required: confirmationsNeeded[p.chain] ?? 12, sandbox: true },
      details: [
        ['Sent', `${usd(p.amount)} ${p.asset}`],
        ['Network', p.chain],
        ['To address', p.address],
        ['Network fee', usd(fee)],
        ['Total', usd(total)],
      ],
    });
  });
  return tx;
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

// ---------------------------------------------------------------------------
// Password and PIN

export async function requestPasswordReset(emailRaw: string) {
  const email = emailRaw.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter the email you signed up with.');
  if (!sb) throw new Error('Password reset needs the online version of Knock. Sandbox accounts in this browser cannot be reset.');
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/app?reset=1` });
  if (error) throw new Error(/rate/i.test(error.message) ? 'Too many reset emails. Wait a few minutes and try again.' : 'Could not send the reset email. Try again.');
}

export function useRecovery() {
  return useSyncExternalStore(subscribe, () => recovering);
}

/** Sets a new password after the reset link, or from Me > Security. */
export async function setNewPassword(password: string) {
  if (password.length < 8) throw new Error('Use at least 8 characters for your password.');
  if (!sb) {
    const u = me();
    db.users = { ...db.users, [u.email]: { ...u, passwordHash: await hash(password) } };
    commit();
    return;
  }
  const { error } = await sb.auth.updateUser({ password });
  if (error) throw new Error(/same/i.test(error.message) ? 'Choose a password you have not used before.' : 'Could not change your password. Try again.');
  recovering = false;
  emit();
}

export async function changePassword(current: string, next: string) {
  const u = me();
  if (sb) {
    const { error } = await sb.auth.signInWithPassword({ email: u.email, password: current });
    if (error) throw new Error('Your current password is not correct.');
  } else if (u.passwordHash !== (await hash(current))) throw new Error('Your current password is not correct.');
  await setNewPassword(next);
}

export async function changePin(current: string, next: string) {
  if (!(await checkPin(current))) throw new Error('Your current PIN is not correct.');
  if (current === next) throw new Error('Choose a different PIN.');
  await setPin(next);
}

// ---------------------------------------------------------------------------
// Send money: to another Knock user, or to any bank account

export async function findKnockUser(q: string): Promise<{ name: string; account: string } | null> {
  const clean = q.replace(/\s/g, '');
  if (clean.length < 10) return null;
  if (sb) {
    const { data, error } = await sb.rpc('find_knock_user', { q: clean });
    if (error) throw new Error('Could not look that up. Check your connection.');
    const r = (data as { name: string; account_number: string }[])?.[0];
    return r ? { name: r.name, account: r.account_number } : null;
  }
  const self = me();
  const phone = clean.replace(/^\+?234/, '0');
  const u = Object.values(db.users).find((x) => x.email !== self.email && (x.accountNumber === clean || x.phone.replace(/^\+?234/, '0') === phone));
  if (!u) return null;
  const [f, l] = u.name.split(' ');
  return { name: f + (l ? ` ${l[0]}.` : ''), account: u.accountNumber };
}

export async function sendToKnock(account: string, name: string, amount: number, note: string, save?: boolean) {
  const u = me();
  if (u.frozenAt) throw new Error('Your account is frozen. Unfreeze it in Me > Security to send money.');
  if (amount < 100) throw new Error('The minimum is ₦100.');
  if (amount > u.balance) throw new Error(`Not enough balance. You have ${naira(u.balance)}.`);
  checkLimit(u, amount);
  if (sb && uid) {
    clearTimeout(saveTimer);
    await save_();
    const { data, error } = await sb.rpc('send_to_knock', { to_account: account, amount, note });
    if (error) throw new Error(cleanError(error.message, 'Could not send. Try again.'));
    cur = normalize({ ...(data as User), name: u.name, phone: u.phone, email: u.email, referralCode: u.referralCode, passwordHash: '' });
    emit();
  } else {
    const to = Object.values(db.users).find((x) => x.accountNumber === account);
    if (!to) throw new Error('We could not find that Knock account.');
    const r = ref();
    const extra: [string, string][] = note.trim() ? [['Note', note.trim()]] : [];
    mutate((x) => {
      debit(x, amount);
      addTx(x, { kind: 'transfer_out', title: `To ${to.name}`, amount: -amount, status: 'completed', details: [['To', to.name], ['Knock account', to.accountNumber], ...extra] });
      x.txs[0].ref = r;
    });
    const t = { ...db.users[to.email] };
    addTx(t, { kind: 'transfer_in', title: `From ${u.name}`, amount, status: 'completed', details: [['From', u.name], ['Knock account', u.accountNumber], ...extra] });
    t.txs[0].ref = r;
    notify(t, `You received ${naira(amount)}`, `From ${u.name}${note.trim() ? ': ' + note.trim() : ''}`);
    db.users = { ...db.users, [t.email]: t };
    commit();
  }
  if (save) saveBeneficiary({ kind: 'knock', name, account });
  return me().txs[0];
}
const save_ = () => save();

export function saveBeneficiary(b: Omit<Beneficiary, 'id'>) {
  mutate((u) => {
    const list = (u.beneficiaries ?? []).filter((x) => !(x.kind === b.kind && x.account === b.account && x.bank === b.bank));
    u.beneficiaries = [{ ...b, id: rid('ben') }, ...list].slice(0, 20);
  });
}

export function removeBeneficiary(id: string) {
  mutate((u) => (u.beneficiaries = (u.beneficiaries ?? []).filter((b) => b.id !== id)));
}

/** Sandbox name check for a bank account (NIBSS name enquiry in production). */
export function resolveAccountName(bank: string, account: string) {
  if (!/^\d{10}$/.test(account)) return '';
  const first = ['ADAEZE', 'CHINEDU', 'FUNMI', 'IBRAHIM', 'NGOZI', 'TUNDE', 'AMAKA', 'SEUN', 'BLESSING', 'EMEKA'];
  const last = ['OKAFOR', 'ADEYEMI', 'BELLO', 'EZE', 'OGUNLEYE', 'MUSA', 'NWOSU', 'BALOGUN', 'OKORO', 'ABUBAKAR'];
  let h = 0;
  for (const c of bank + account) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `${first[h % 10]} ${last[(h >> 4) % 10]}`;
}

export function sendToBank(bank: string, account: string, amount: number, note: string, save?: boolean, a?: Assessment) {
  const name = resolveAccountName(bank, account);
  let tx!: Tx;
  mutate((u) => {
    if (!tierRules[u.tier]?.canWithdraw) throw new Error('Verify your BVN and NIN (Tier 2) to send to a bank.');
    if (!/^\d{10}$/.test(account)) throw new Error('Account numbers are 10 digits.');
    debit(u, amount);
    tx = addTx(u, {
      kind: 'withdrawal',
      title: `To ${name} · ${bankName(bank)}`,
      amount: -amount,
      ...checked(a),
      dest: { type: 'bank', bank, account },
      details: [['Bank', bankName(bank)], ['Account', account], ['Account name', name + ' (sandbox)'], ['Fee', naira(0)], ...(note.trim() ? ([['Note', note.trim()]] as [string, string][]) : [])],
    });
  });
  if (save) saveBeneficiary({ kind: 'bank', name, account, bank });
  return tx;
}

// ---------------------------------------------------------------------------
// Rewards: ₦100 welcome bonus after the first completed dollar trade, ₦5,000 when
// a friend you invited passes $500 in completed trades. Worked out on the server.

export type Reward = { id: string; kind: 'welcome' | 'referral'; amount: number; note: string; created_at: string };
let rewards: Reward[] = [];
const qualifying = ['usd_buy', 'usd_sell', 'usd_cashout', 'usd_onramp'];

async function loadRewards() {
  if (!sb || !uid) return;
  const { data } = await sb.from('rewards').select('id, kind, amount, note, created_at').order('created_at', { ascending: false });
  rewards = (data as Reward[]) ?? [];
  emit();
}

export function useRewards(): Reward[] {
  const u = useMe();
  const list = useSyncExternalStore(subscribe, () => rewards);
  if (sb || !u) return list;
  // Browser-only sandbox: the welcome bonus is worked out here.
  const first = [...u.txs].reverse().find((t) => qualifying.includes(t.kind) && t.status === 'completed');
  return first ? [{ id: 'welcome', kind: 'welcome', amount: 100, note: 'Welcome bonus for your first completed trade', created_at: new Date(first.at).toISOString() }] : [];
}

export const tradeVolumeUsd = (u: User) => u.txs.filter((t) => qualifying.includes(t.kind) && t.status === 'completed').reduce((s, t) => s + Math.abs(t.usd ?? 0), 0);

export type Referral = { name: string; joined: string; volume_usd: number; rewarded: boolean };
export async function myReferrals(): Promise<Referral[]> {
  if (!sb) return [];
  const { data, error } = await sb.rpc('my_referrals');
  if (error) throw new Error('Could not load your invites.');
  return (data as Referral[]) ?? [];
}

export function referralCode(u: User) {
  if (u.referralCode) return u.referralCode;
  let h = 0;
  for (const c of u.email) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (u.name.split(' ')[0].replace(/[^A-Za-z]/g, '').slice(0, 6).toUpperCase() || 'KNOCK') + String(h % 10000).padStart(4, '0');
}

export const inviteLink = (u: User) => `${location.origin}/?ref=${referralCode(u)}`;

// ---------------------------------------------------------------------------
// Tier 3: address and proof of address

export const nigerianStates = ['Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT Abuja', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara'];

export function submitTier3(p: { address: string; city: string; state: string; doc: string; file: string }) {
  if (p.address.trim().length < 6) throw new Error('Enter your house number and street.');
  if (p.city.trim().length < 2) throw new Error('Enter your city or town.');
  if (!p.state) throw new Error('Choose your state.');
  if (!p.file) throw new Error('Add a photo or PDF of your proof of address.');
  mutate((u) => {
    if (u.tier < 2) throw new Error('Verify your BVN and NIN (Tier 2) first.');
    u.kyc3 = { address: p.address.trim(), city: p.city.trim(), state: p.state, doc: p.doc, status: 'review', at: Date.now() };
    notify(u, 'Address check started', 'We are reviewing your proof of address. It usually takes a few minutes.', true);
  });
}

let approving = false;
async function approveTier3IfDue(u: User) {
  const k = u.kyc3;
  if (!k || k.status !== 'review' || Date.now() - k.at < 15_000 || approving) return;
  approving = true;
  try {
    if (sb) {
      const { error } = await sb.rpc('sandbox_verify_tier3', { address: k.address, city: k.city, state: k.state });
      if (error) return;
    }
    mutate((x) => {
      x.tier = 3;
      x.kyc3 = { ...k, status: 'approved' };
      notify(x, 'You are now Tier 3', 'Your address is verified and your daily limit is now ₦50,000,000.');
    });
  } finally {
    approving = false;
  }
}

// ---------------------------------------------------------------------------
// Statements

export function statementRows(u: User, from: number, to: number) {
  return u.txs.filter((t) => t.at >= from && t.at <= to).sort((a, b) => a.at - b.at);
}

export function statementCsv(u: User, from: number, to: number) {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = [['Date', 'Description', 'Reference', 'Status', 'Naira', 'Dollars'].join(',')];
  for (const t of statementRows(u, from, to))
    lines.push([new Date(t.at).toISOString().replace('T', ' ').slice(0, 16), esc(t.title), t.ref, t.status, t.usd === undefined ? t.amount.toFixed(2) : '', t.usd !== undefined ? t.usd.toFixed(2) : ''].join(','));
  return lines.join('\n');
}

export function rawState() {
  return mode === 'cloud' ? { me: cur } : db;
}

// Account security: 2FA (authenticator app), passkeys (Face ID / fingerprint),
// devices and login activity, withdrawal addresses, account freeze, risk checks.
// The rules live on the server (supabase/migrations/20261205140000_knock_security.sql);
// this file is the app's side of them.
import { sb } from './cloud';

// ---------------------------------------------------------------------------
// This device

export function deviceId(): string {
  try {
    let id = localStorage.getItem('knock.device');
    if (!id) {
      const b = new Uint8Array(12);
      crypto.getRandomValues(b);
      id = 'dev_' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
      localStorage.setItem('knock.device', id);
    }
    return id;
  } catch {
    return 'dev_unknown0';
  }
}

/** "iPhone · Safari", "Android · Chrome", "Mac · Chrome", from the user agent. */
export function deviceLabel(ua = navigator.userAgent): string {
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? (/;\s*([^;)]+?)\s+Build\//.exec(ua)?.[1] ?? 'Android')
        : /Mac OS X/.test(ua)
          ? 'Mac'
          : /Windows/.test(ua)
            ? 'Windows PC'
            : /Linux/.test(ua)
              ? 'Linux'
              : 'Unknown device';
  const br = /EdgA?\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${os} · ${br}`;
}

function need() {
  if (!sb) throw new Error('This needs the online version of Knock.');
  return sb;
}

/** Server messages look like "KNOCK:code|Readable message". */
export function cleanError(m: string | undefined, fallback = 'Something went wrong. Try again.') {
  if (!m) return fallback;
  const k = /^KNOCK:([a-z_]+)\|(.*)$/s.exec(m);
  return k ? k[2] : m;
}
export const errorCode = (m: string | undefined) => /^KNOCK:([a-z_]+)\|/.exec(m ?? '')?.[1] ?? '';

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await need().rpc(fn, args);
  if (error) throw new Error(cleanError(error.message));
  return data as T;
}

// ---------------------------------------------------------------------------
// Logins and devices

export async function recordLogin(method: 'password' | 'passkey') {
  if (!sb) return;
  try {
    await rpc('record_login', { device_id: deviceId(), label: deviceLabel(), method, user_agent: navigator.userAgent });
  } catch {
    /* activity logging must never block a login */
  }
}

/** True when the server says this device was signed out from another device. */
export async function pingDevice(): Promise<boolean> {
  if (!sb) return false;
  try {
    const r = await rpc<{ revoked: boolean; known?: boolean }>('device_ping', { device_id: deviceId() });
    if (!r.revoked && r.known === false) await recordLogin('password');
    return r.revoked;
  } catch {
    return false;
  }
}

export type Device = { device_id: string; label: string; ip: string | null; first_seen: string; last_seen: string; revoked_at: string | null };
export type LoginEvent = { id: number; device_id: string; label: string; ip: string | null; method: string; new_device: boolean; created_at: string };

export async function listDevices(): Promise<Device[]> {
  const { data, error } = await need().from('devices').select('device_id, label, ip, first_seen, last_seen, revoked_at').order('last_seen', { ascending: false });
  if (error) throw new Error('Could not load your devices.');
  return data as Device[];
}

export async function listLogins(): Promise<LoginEvent[]> {
  const { data, error } = await need().from('login_events').select('id, device_id, label, ip, method, new_device, created_at').order('created_at', { ascending: false }).limit(30);
  if (error) throw new Error('Could not load your login activity.');
  return data as LoginEvent[];
}

export const revokeDevice = (id: string) => rpc<void>('revoke_device', { device_id: id });
export const revokeOtherDevices = () => rpc<number>('revoke_other_devices');

// ---------------------------------------------------------------------------
// Two-step login (TOTP authenticator app)

export type Totp = { id: string; name: string; created: string };

export async function totpFactors(): Promise<Totp[]> {
  if (!sb) return [];
  const { data, error } = await sb.auth.mfa.listFactors();
  if (error) throw new Error('Could not load your two-step settings.');
  return (data?.totp ?? []).filter((f) => f.status === 'verified').map((f) => ({ id: f.id, name: f.friendly_name ?? 'Authenticator app', created: f.created_at }));
}

/** Does this session still need the authenticator code? */
export async function needsMfa(): Promise<boolean> {
  if (!sb) return false;
  const { data } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  return !!data && data.nextLevel === 'aal2' && data.currentLevel !== 'aal2';
}

export async function startTotp() {
  const c = need();
  // Clear any half-finished setup first, so a fresh QR code is shown.
  const { data: list } = await c.auth.mfa.listFactors();
  for (const f of list?.all ?? []) if (f.factor_type === 'totp' && f.status !== 'verified') await c.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await c.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator ' + new Date().toISOString().slice(0, 16), issuer: 'Knock' });
  if (error || !data) throw new Error(/insufficient_aal|aal2/i.test(error?.message ?? '') ? 'Enter your current authenticator code first.' : 'Could not start two-step setup. Try again.');
  return { factorId: data.id, uri: data.totp.uri, secret: data.totp.secret };
}

export async function verifyTotp(factorId: string, code: string) {
  if (!/^\d{6}$/.test(code)) throw new Error('Enter the 6-digit code from your authenticator app.');
  const { error } = await need().auth.mfa.challengeAndVerify({ factorId, code });
  if (error) throw new Error(/invalid|expired/i.test(error.message) ? 'That code is not right. Check the time on your phone and try the newest code.' : 'Could not check the code. Try again.');
}

/** Second step of a login: checks the code against the person's authenticator. */
export async function verifyLoginCode(code: string) {
  const f = (await totpFactors())[0];
  if (!f) throw new Error('No authenticator is set up on this account.');
  await verifyTotp(f.id, code);
}

export async function removeTotp(factorId: string) {
  const { error } = await need().auth.mfa.unenroll({ factorId });
  if (error) throw new Error(/aal2|insufficient/i.test(error.message) ? 'Enter your authenticator code first.' : 'Could not turn off two-step login. Try again.');
  await need().auth.refreshSession();
}

// ---------------------------------------------------------------------------
// Passkeys: Face ID, Touch ID, fingerprint or screen lock

export const passkeySupported = () => typeof window !== 'undefined' && !!window.PublicKeyCredential && window.isSecureContext;

let passkeyFlag: Promise<boolean> | null = null;
/** Whether passkey sign-in is switched on for the Knock project (Supabase Auth setting). */
export function passkeysEnabled(): Promise<boolean> {
  if (!sb || !passkeySupported()) return Promise.resolve(false);
  passkeyFlag ??= (async () => {
    try {
      const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? 'https://djpvptztfafyawuaqnrf.supabase.co';
      const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ?? 'sb_publishable_KoR6ENWIq1B_dujs9Vimxw_GdVyu2Ka';
      const r = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } });
      return !!(await r.json()).passkeys_enabled;
    } catch {
      return false;
    }
  })();
  return passkeyFlag;
}

function passkeyError(e: { message?: string; code?: string } | null | undefined, fallback: string) {
  const m = `${e?.code ?? ''} ${e?.message ?? ''}`;
  if (/abort|cancel|NotAllowed/i.test(m)) return 'Cancelled. Try again when you are ready.';
  if (/passkey_disabled/i.test(m)) return 'Face ID and fingerprint login are not switched on yet.';
  if (/credential_exists/i.test(m)) return 'This device is already set up for Face ID / fingerprint login.';
  if (/not_found/i.test(m)) return 'This passkey is not linked to a Knock account. Log in with your password, then set it up in Security.';
  return fallback;
}

export type Passkey = { id: string; friendly_name?: string; created_at: string; last_used_at?: string };

export async function listPasskeys(): Promise<Passkey[]> {
  const { data, error } = await need().auth.passkey.list();
  if (error) return [];
  return (data ?? []) as Passkey[];
}

export async function addPasskey() {
  const { error } = await need().auth.registerPasskey();
  if (error) throw new Error(passkeyError(error, 'Could not set up Face ID / fingerprint login. Try again.'));
}

export async function deletePasskey(id: string) {
  const { error } = await need().auth.passkey.delete({ passkeyId: id });
  if (error) throw new Error('Could not remove it. Try again.');
}

export async function passkeySignIn() {
  const { data, error } = await need().auth.signInWithPasskey();
  if (error || !data?.user) throw new Error(passkeyError(error, 'Could not log in with Face ID / fingerprint. Use your password.'));
  return data.user;
}

// ---------------------------------------------------------------------------
// Account freeze

export const freezeAccount = (reason = '') => rpc<void>('freeze_account', { reason });
export const unfreezeAccount = () => rpc<void>('unfreeze_account');

/** Signs in again with the password (proves it is really the owner), then the code if 2FA is on. */
export async function confirmPassword(email: string, password: string) {
  const { error } = await need().auth.signInWithPassword({ email, password });
  if (error) throw new Error('Your password is not correct.');
}

// ---------------------------------------------------------------------------
// Withdrawal addresses (whitelist) and risk checks

export type SavedAddress = {
  id: string;
  kind: 'bank' | 'crypto';
  label: string;
  bank: string | null;
  account: string | null;
  account_name: string | null;
  asset: string | null;
  chain: string | null;
  address: string | null;
  created_at: string;
  active_at: string;
};

export const COOLING_HOURS = 24;

// Browser-only sandbox ("?sandbox=local"): addresses live in this browser.
const LKEY = 'knock.local.addresses';
const localList = (): SavedAddress[] => {
  try {
    return JSON.parse(localStorage.getItem(LKEY) ?? '[]');
  } catch {
    return [];
  }
};
const localSave = (l: SavedAddress[]) => localStorage.setItem(LKEY, JSON.stringify(l));
/** Sandbox only: ends the cooling period at once so testers can try a send. */
export function skipCooling(id: string) {
  localSave(localList().map((a) => (a.id === id ? { ...a, active_at: new Date().toISOString() } : a)));
  window.dispatchEvent(new Event('knock-addresses'));
}

export async function listAddresses(): Promise<SavedAddress[]> {
  if (!sb) return localList();
  const { data, error } = await need()
    .from('withdrawal_addresses')
    .select('id, kind, label, bank, account, account_name, asset, chain, address, created_at, active_at')
    .is('removed_at', null)
    .order('created_at', { ascending: false });
  if (error) throw new Error('Could not load your saved addresses.');
  return data as SavedAddress[];
}

export type NewAddress = { kind: 'bank' | 'crypto'; label: string; bank?: string; account?: string; account_name?: string; asset?: string; chain?: string; address?: string };

export function checkAddress(a: NewAddress) {
  if (a.kind === 'bank') {
    if (!a.bank) throw new Error('Choose a bank.');
    if (!/^\d{10}$/.test(a.account ?? '')) throw new Error('Account numbers are 10 digits.');
  } else {
    if (a.asset !== 'USDT' && a.asset !== 'USDC') throw new Error('Choose USDT or USDC.');
    if (a.chain === 'Tron' && !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a.address ?? '')) throw new Error('That is not a Tron address. Tron addresses start with T and have 34 characters.');
    if ((a.chain === 'Ethereum' || a.chain === 'Base') && !/^0x[0-9a-fA-F]{40}$/.test(a.address ?? '')) throw new Error(`That is not an ${a.chain} address. It starts with 0x and has 42 characters.`);
  }
}

const changed = () => window.dispatchEvent(new Event('knock-addresses'));
/** Re-runs `fn` whenever a saved address is added or removed. */
export function onAddressesChanged(fn: () => void) {
  window.addEventListener('knock-addresses', fn);
  return () => window.removeEventListener('knock-addresses', fn);
}

export async function addAddress(a: NewAddress): Promise<SavedAddress> {
  const r = await addAddressRaw(a);
  changed();
  return r;
}

async function addAddressRaw(a: NewAddress): Promise<SavedAddress> {
  checkAddress(a);
  if (!sb) {
    const l = localList();
    if (l.some((x) => x.kind === a.kind && x.account === (a.account ?? null) && x.bank === (a.bank ?? null) && x.address === (a.address ?? null))) throw new Error('You already saved this address.');
    const now = Date.now();
    const rec: SavedAddress = { id: 'adr_' + now.toString(36), kind: a.kind, label: a.label, bank: a.bank ?? null, account: a.account ?? null, account_name: a.account_name ?? null, asset: a.asset ?? null, chain: a.chain ?? null, address: a.address ?? null, created_at: new Date(now).toISOString(), active_at: new Date(now + COOLING_HOURS * 3600_000).toISOString() };
    localSave([rec, ...l]);
    return rec;
  }
  return rpc<SavedAddress>('add_withdrawal_address', {
    kind: a.kind,
    label: a.label,
    bank: a.bank ?? null,
    account: a.account ?? null,
    account_name: a.account_name ?? null,
    asset: a.asset ?? null,
    chain: a.chain ?? null,
    address: a.address ?? null,
  });
}

export async function removeAddress(id: string) {
  if (!sb) localSave(localList().filter((a) => a.id !== id));
  else await rpc<void>('remove_withdrawal_address', { id });
  changed();
}
export const setWhitelistOnly = (on: boolean) => rpc<void>('set_whitelist_only', { on_: on });

export type Dest = { type: 'bank'; bank: string; account: string } | { type: 'crypto'; asset: string; chain: string; address: string };
export type Assessment = { action: 'allow' | 'hold' | 'block'; rules?: string[]; code?: string; message?: string };

export const ruleText: Record<string, string> = {
  large_amount: 'This is a large amount',
  new_device: 'You signed in on this device in the last 24 hours',
  recent_security_change: 'Your password or two-step login changed in the last 24 hours',
  velocity: 'Many withdrawals in the last hour',
  pass_through: 'Most of a deposit from the last 30 minutes is leaving straight away',
  new_destination: 'A large first payment to a new account',
};

/** Finds the saved address that matches a destination. */
export const matchAddress = (list: SavedAddress[], d: Dest) =>
  list.find((a) => (d.type === 'bank' ? a.kind === 'bank' && a.bank === d.bank && a.account === d.account : a.kind === 'crypto' && a.chain === d.chain && a.address === d.address));

export async function assessWithdrawal(kind: 'withdrawal' | 'usd_cashout' | 'usd_send', amountNgn: number, amountUsd: number, dest: Dest, local?: { frozen: boolean; whitelistOnly: boolean }): Promise<Assessment> {
  if (!sb) {
    // Browser-only sandbox: the same block rules, plus the large-amount hold.
    if (local?.frozen) return { action: 'block', code: 'frozen', message: 'Your account is frozen. Unfreeze it in Me > Security to send money.' };
    if (kind === 'usd_send' || (dest.type === 'bank' && local?.whitelistOnly)) {
      const w = matchAddress(localList(), dest);
      if (!w) return { action: 'block', code: 'whitelist', message: kind === 'usd_send' ? 'You can only send to a saved address. Add it in Me > Security > Withdrawal addresses.' : 'Saved accounts only is on. Add this account in Me > Security > Withdrawal addresses first.' };
      if (new Date(w.active_at).getTime() > Date.now()) return { action: 'block', code: 'cooling', message: `This address is new. For your safety you can use it from ${new Date(w.active_at).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.` };
    }
    const v = Math.abs(amountNgn) + Math.abs(amountUsd) * 1550;
    return v >= 2_000_000 ? { action: 'hold', rules: ['large_amount'] } : { action: 'allow' };
  }
  return rpc<Assessment>('assess_withdrawal', { kind, amount_ngn: amountNgn, amount_usd: amountUsd, dest });
}

export const cancelHeldRpc = (txId: string) => rpc<unknown>('cancel_held', { tx_id: txId });

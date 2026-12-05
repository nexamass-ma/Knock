// Sample data for "Preview with sample data". Same shapes as the real admin_* functions,
// kept in this browser tab only. Actions work (freeze, release holds, adjustments) so the
// flows can be tried without touching real accounts.

type Row = Record<string, any>;

const FIRST = ['Adaeze', 'Tunde', 'Chioma', 'Ibrahim', 'Funmi', 'Emeka', 'Zainab', 'Segun', 'Ngozi', 'Kelechi', 'Aisha', 'Bayo', 'Ifeoma', 'Musa', 'Temi', 'Obinna', 'Halima', 'Yemi', 'Uche', 'Kemi', 'Dami', 'Nkechi', 'Sola', 'Chinedu', 'Bisi', 'Femi', 'Amaka', 'Gbenga', 'Hauwa', 'Tobi', 'Ese', 'Ola', 'Rita', 'Victor', 'Joy', 'Peter'];
const LAST = ['Okafor', 'Adeyemi', 'Bello', 'Eze', 'Balogun', 'Nwosu', 'Abubakar', 'Ogunleye', 'Okeke', 'Lawal', 'Danjuma', 'Ojo', 'Uzor', 'Afolabi'];
const BANKS = ['GTBank', 'Access Bank', 'Zenith Bank', 'First Bank', 'UBA', 'Kuda', 'Opay', 'Moniepoint'];

let seed = 42;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const hex = (n: number) => Array.from({ length: n }, () => Math.floor(rnd() * 16).toString(16)).join('');
const uuid = () => `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;
const ago = (mins: number) => new Date(Date.now() - mins * 60000).toISOString();
const round = (n: number) => Math.round(n * 100) / 100;

const ME = { user_id: 'demo-owner', email: 'you@knock.ng', name: 'You (sample)', role: 'owner', active: true, created_at: ago(60 * 24 * 20), last_seen: ago(1) };

interface DB {
  profiles: Row[];
  wallets: Record<string, { balance_ngn: number; balance_usd: number; updated_at: string }>;
  txs: Row[];
  flags: Row[];
  devices: Row[];
  logins: Row[];
  addresses: Row[];
  rewards: Row[];
  notes: Row[];
  locks: Record<string, Row>;
  adjustments: Row[];
  audit: Row[];
  staff: Row[];
  invites: Row[];
  config: Row[];
}

function build(): DB {
  const db: DB = { profiles: [], wallets: {}, txs: [], flags: [], devices: [], logins: [], addresses: [], rewards: [], notes: [], locks: {}, adjustments: [], audit: [], staff: [], invites: [], config: [] };
  for (let i = 0; i < 48; i++) {
    const fn = pick(FIRST);
    const ln = pick(LAST);
    const id = uuid();
    const created = Math.floor(rnd() * 60 * 24 * 40) + 30;
    const tier = rnd() < 0.45 ? 1 : rnd() < 0.75 ? 2 : 3;
    db.profiles.push({
      id, name: `${fn} ${ln}`, phone: '+23480' + Math.floor(10000000 + rnd() * 89999999), account_number: '50' + Math.floor(10000000 + rnd() * 89999999),
      tier, created_at: ago(created), referral_code: (fn.slice(0, 4) + Math.floor(rnd() * 90 + 10)).toUpperCase(),
      referred_by: i > 6 && rnd() < 0.3 ? db.profiles[Math.floor(rnd() * 6)].id : null, frozen_at: null, frozen_reason: null, whitelist_only: rnd() < 0.2,
      security_changed_at: null, email: `${fn.toLowerCase()}.${ln.toLowerCase()}@example.com`,
    });
    db.wallets[id] = { balance_ngn: round(rnd() < 0.2 ? 0 : rnd() * 900000), balance_usd: round(rnd() < 0.5 ? 0 : rnd() * 1800), updated_at: ago(Math.floor(rnd() * 600)) };
    const devs = rnd() < 0.3 ? 2 : 1;
    for (let d = 0; d < devs; d++) {
      const label = pick(['iPhone · Safari', 'Android · Chrome', 'Windows · Chrome', 'Mac · Safari']);
      const dev = { user_id: id, device_id: hex(16), label, user_agent: label, ip: `102.89.${Math.floor(rnd() * 255)}.${Math.floor(rnd() * 255)}`, first_seen: ago(created - 5 - d * 600), last_seen: ago(Math.floor(rnd() * 3000)), revoked_at: null };
      db.devices.push(dev);
      for (let l = 0; l < 3; l++) db.logins.push({ id: db.logins.length + 1, user_id: id, device_id: dev.device_id, label, ip: dev.ip, method: rnd() < 0.2 ? 'passkey' : 'password', new_device: d > 0 && l === 2, created_at: ago(Math.floor(rnd() * 60 * 24 * 6)) });
    }
    if (rnd() < 0.35) {
      const crypto = rnd() < 0.5;
      db.addresses.push({ id: uuid(), user_id: id, kind: crypto ? 'crypto' : 'bank', label: crypto ? 'My Binance' : 'Salary account', bank: crypto ? null : pick(BANKS), account: crypto ? null : String(Math.floor(1e9 + rnd() * 8.9e9)), account_name: crypto ? null : `${fn} ${ln}`, asset: crypto ? 'USDT' : null, chain: crypto ? 'Tron' : null, address: crypto ? 'T' + hex(33) : null, created_at: ago(Math.floor(rnd() * 3000)), active_at: ago(Math.floor(rnd() * 3000) - 1440), removed_at: null });
    }
  }
  // shared IP signal
  db.logins.push({ id: 9001, user_id: db.profiles[3].id, label: 'Android · Chrome', ip: '197.210.55.12', method: 'password', new_device: true, created_at: ago(90) });
  db.logins.push({ id: 9002, user_id: db.profiles[9].id, label: 'Android · Chrome', ip: '197.210.55.12', method: 'password', new_device: true, created_at: ago(70) });
  db.logins.push({ id: 9003, user_id: db.profiles[14].id, label: 'Android · Chrome', ip: '197.210.55.12', method: 'password', new_device: true, created_at: ago(40) });

  const KINDS: [string, string, number][] = [
    ['deposit', 'Bank deposit', 1], ['withdrawal', 'To bank', -1], ['usd_buy', 'Bought USDT', 0], ['usd_sell', 'Sold USDT', 0], ['usd_receive', 'Received USDT', 2], ['usd_send', 'Sent USDT', -2],
    ['transfer_out', 'To Knock user', -1], ['transfer_in', 'From Knock user', 1], ['airtime', 'MTN airtime', -1], ['data', 'Airtel data', -1], ['electricity', 'Ikeja Electric', -1], ['cable', 'DStv Compact', -1],
  ];
  for (let i = 0; i < 360; i++) {
    const p = pick(db.profiles);
    const [kind, title, sign] = pick(KINDS);
    const rate = 1580;
    let ngn = 0;
    let usd: number | null = null;
    if (sign === 1) ngn = round(5000 + rnd() * 400000);
    if (sign === -1) ngn = -round(1000 + rnd() * 250000);
    if (sign === 2) usd = round(20 + rnd() * 900);
    if (sign === -2) usd = -round(20 + rnd() * 600);
    if (kind === 'usd_buy') { usd = round(10 + rnd() * 600); ngn = -round(usd * rate); }
    if (kind === 'usd_sell') { usd = -round(10 + rnd() * 500); ngn = round(-usd * 1530); }
    const mins = Math.floor(Math.pow(rnd(), 1.6) * 60 * 24 * 14);
    const status = rnd() < 0.05 ? 'failed' : rnd() < 0.04 ? 'pending' : 'completed';
    const details: string[][] = [];
    if (kind === 'withdrawal') details.push(['Bank', pick(BANKS)], ['Account', String(Math.floor(1e9 + rnd() * 8.9e9))]);
    if (kind === 'usd_send') details.push(['Network', 'Tron'], ['Address', 'T' + hex(33)]);
    if (kind.startsWith('usd_b') || kind.startsWith('usd_s')) details.push(['Rate', `₦${kind === 'usd_buy' ? rate : 1530}/$`]);
    db.txs.push({ user_id: p.id, id: 'tx_' + hex(8), ref: 'KNK' + hex(9).toUpperCase(), kind, title, amount_ngn: ngn, amount_usd: usd, status, details, created_at: ago(mins), name: p.name, account_number: p.account_number });
  }
  db.txs.sort((a, b) => b.created_at.localeCompare(a.created_at));

  const holdRules = [['large_amount'], ['new_device', 'new_destination'], ['pass_through'], ['velocity'], ['recent_security_change']];
  for (let i = 0; i < 5; i++) {
    const p = db.profiles[i * 4 + 2];
    const usdk = i === 1;
    const t = { user_id: p.id, id: 'tx_' + hex(8), ref: 'KNK' + hex(9).toUpperCase(), kind: usdk ? 'usd_send' : 'withdrawal', title: usdk ? 'Sent USDT' : 'To bank', amount_ngn: usdk ? 0 : -round(250000 + rnd() * 2500000), amount_usd: usdk ? -round(400 + rnd() * 2000) : null, status: 'pending', details: usdk ? [['Network', 'Tron'], ['Address', 'T' + hex(33)]] : [['Bank', pick(BANKS)], ['Account', String(Math.floor(1e9 + rnd() * 8.9e9))]], created_at: ago(20 + i * 75), name: p.name, account_number: p.account_number };
    db.txs.unshift(t);
    db.flags.push({ id: uuid(), user_id: p.id, tx_id: t.id, kind: t.kind, amount_ngn: t.amount_ngn, amount_usd: t.amount_usd, rules: holdRules[i], action: 'hold', status: 'open', created_at: t.created_at, resolved_at: null });
  }
  db.flags.push({ id: uuid(), user_id: db.profiles[30].id, tx_id: db.txs[100].id, kind: 'withdrawal', amount_ngn: -2400000, amount_usd: null, rules: ['large_amount'], action: 'hold', status: 'released', created_at: ago(3000), resolved_at: ago(2900) });

  const frozen = db.profiles[11];
  frozen.frozen_at = ago(400);
  frozen.frozen_reason = 'Lost my phone';
  const locked = db.profiles[17];
  locked.frozen_at = ago(1300);
  locked.frozen_reason = 'Frozen by Knock: chargeback reported by sending bank';
  db.locks[locked.id] = { user_id: locked.id, reason: 'Chargeback reported by sending bank', locked_by: 'demo-compliance', locked_at: ago(1300) };

  db.profiles.forEach((p) => {
    if (rnd() < 0.5) db.rewards.push({ id: uuid(), user_id: p.id, kind: 'welcome', amount: 100, source_user: null, note: 'Welcome bonus for your first completed trade', created_at: ago(Math.floor(rnd() * 20000)), name: p.name });
    if (p.referred_by && rnd() < 0.4) {
      const r = db.profiles.find((x) => x.id === p.referred_by)!;
      db.rewards.push({ id: uuid(), user_id: r.id, kind: 'referral', amount: 5000, source_user: p.id, note: `${p.name.split(' ')[0]} passed $500 in trades`, created_at: ago(Math.floor(rnd() * 20000)), name: r.name, source_name: p.name });
    }
  });

  db.staff = [
    ME,
    { user_id: 'demo-compliance', email: 'compliance@knock.ng', name: 'Ada (Compliance)', role: 'compliance', active: true, created_at: ago(60 * 24 * 12), last_seen: ago(35), has_2fa: true },
    { user_id: 'demo-finance', email: 'finance@knock.ng', name: 'Bola (Finance)', role: 'finance', active: true, created_at: ago(60 * 24 * 9), last_seen: ago(300), has_2fa: true },
    { user_id: 'demo-support', email: 'support@knock.ng', name: 'Dayo (Support)', role: 'support', active: true, created_at: ago(60 * 24 * 5), last_seen: ago(12), has_2fa: true },
  ];
  db.invites = [{ email: 'ops@knock.ng', role: 'viewer', invited_by: ME.user_id, created_at: ago(600), expires_at: ago(-60 * 24 * 6) }];
  db.adjustments = [
    { id: uuid(), user_id: db.profiles[5].id, currency: 'NGN', amount: 15000, reason: 'Electricity token failed but customer was charged (Ikeja ref 88213)', status: 'pending', requested_by: 'demo-finance', requested_email: 'finance@knock.ng', requested_at: ago(55), name: db.profiles[5].name, account_number: db.profiles[5].account_number },
    { id: uuid(), user_id: db.profiles[8].id, currency: 'USD', amount: -12.5, reason: 'Duplicate USDT credit from provider retry', status: 'applied', requested_by: 'demo-finance', requested_email: 'finance@knock.ng', requested_at: ago(3000), decided_email: 'you@knock.ng', decided_at: ago(2950), name: db.profiles[8].name, account_number: db.profiles[8].account_number },
  ];
  db.audit = [
    { id: 3, at: ago(55), staff_email: 'finance@knock.ng', staff_role: 'finance', action: 'adjustment.requested', target_user: db.profiles[5].id, target: db.adjustments[0].id, reason: db.adjustments[0].reason, detail: { currency: 'NGN', amount: 15000 }, target_name: db.profiles[5].name },
    { id: 2, at: ago(1300), staff_email: 'compliance@knock.ng', staff_role: 'compliance', action: 'customer.frozen', target_user: locked.id, reason: 'Chargeback reported by sending bank', detail: {}, target_name: locked.name },
    { id: 1, at: ago(2900), staff_email: 'compliance@knock.ng', staff_role: 'compliance', action: 'hold.released', target_user: db.profiles[30].id, target: db.txs[100].id, reason: 'Called customer, confirmed rent payment', detail: { rules: ['large_amount'] }, target_name: db.profiles[30].name },
  ];
  db.notes = [{ id: 1, user_id: locked.id, staff_email: 'compliance@knock.ng', body: 'Sending bank (Access) emailed about a disputed ₦380,000 transfer. Waiting for their letter.', created_at: ago(1290) }];
  db.config = [
    ['fee_usd_send', 1, 'Flat fee on sending USDT/USDC out, in dollars'], ['fee_withdrawal_ngn', 0, 'Flat fee on Naira withdrawals to a bank, in Naira'],
    ['hold_large_amount_ngn', 2000000, 'Withdrawals at or above this (Naira value) are held for review'], ['maintenance', false, 'When true, show a maintenance banner in the app'],
    ['spread_pct', 1, 'Knock margin on each side of the market USDT/USDC to NGN rate, in percent'], ['tier1_daily_ngn', 50000, 'Tier 1 daily send limit, in Naira'],
    ['tier2_daily_ngn', 1000000, 'Tier 2 daily send limit, in Naira'], ['tier3_daily_ngn', 10000000, 'Tier 3 daily send limit, in Naira'],
  ].map(([key, value, note]) => ({ key, value, note, updated_at: ago(60 * 24), updated_by: null }));
  return db;
}

let DB: DB | null = null;
const db = () => (DB ??= build());

const fail = (code: string, msg: string): never => {
  throw new Error(`KNOCK:${code}|${msg}`);
};
const reason = (r: unknown) => {
  const s = String(r ?? '').trim();
  if (s.length < 4) fail('reason', 'Write a short reason. It goes in the audit log.');
  return s;
};
const prof = (u: unknown) => db().profiles.find((p) => p.id === u) ?? fail('not_found', 'No customer with that id.');
let auditId = 100;
const audit = (action: string, target_user: string | null, target: string | null, why: string | null, detail: Row = {}) =>
  db().audit.unshift({ id: ++auditId, at: new Date().toISOString(), staff_email: ME.email, staff_role: ME.role, action, target_user, target, reason: why, detail, target_name: target_user ? db().profiles.find((p) => p.id === target_user)?.name : null });
const withUser = (r: Row) => ({ ...r, name: db().profiles.find((p) => p.id === r.user_id)?.name, account_number: db().profiles.find((p) => p.id === r.user_id)?.account_number });
const dayKey = (iso: string) => new Date(new Date(iso).getTime() + 3600000).toISOString().slice(0, 10);

export function demoRpc(fn: string, a: Row): unknown {
  const d = db();
  const now = new Date().toISOString();
  switch (fn) {
    case 'admin_me':
      return { staff: { id: ME.user_id, email: ME.email, name: ME.name, role: ME.role }, aal: 'aal2', perms: ['view', 'note', 'freeze', 'devices', 'holds', 'kyc', 'adjust_request', 'adjust_approve', 'config', 'audit', 'staff'] };
    case 'admin_overview': {
      const since = (m: number) => Date.now() - m * 60000;
      const t24 = d.txs.filter((t) => Date.parse(t.created_at) > since(1440));
      const tiers: Row = {};
      d.profiles.forEach((p) => (tiers[p.tier] = (tiers[p.tier] ?? 0) + 1));
      const daily = Array.from({ length: 14 }, (_, i) => {
        const day = dayKey(new Date(Date.now() - (13 - i) * 86400000).toISOString());
        const xs = d.txs.filter((t) => t.status === 'completed' && dayKey(t.created_at) === day);
        return { day, count: xs.length, ngn: xs.reduce((s, t) => s + Math.abs(t.amount_ngn), 0), usd: xs.reduce((s, t) => s + Math.abs(t.amount_usd ?? 0), 0), signups: d.profiles.filter((p) => dayKey(p.created_at) === day).length };
      });
      const kinds: Record<string, Row> = {};
      d.txs.filter((t) => Date.parse(t.created_at) > since(10080)).forEach((t) => {
        const k = (kinds[t.kind] ??= { kind: t.kind, count: 0, ngn: 0, usd: 0 });
        k.count++;
        k.ngn += Math.abs(t.amount_ngn);
        k.usd += Math.abs(t.amount_usd ?? 0);
      });
      return {
        users: d.profiles.length, users_24h: d.profiles.filter((p) => Date.parse(p.created_at) > since(1440)).length, users_7d: d.profiles.filter((p) => Date.parse(p.created_at) > since(10080)).length,
        tiers, ngn_total: Object.values(d.wallets).reduce((s, w) => s + w.balance_ngn, 0), usd_total: Object.values(d.wallets).reduce((s, w) => s + w.balance_usd, 0),
        tx_24h: t24.length, ngn_volume_24h: t24.filter((t) => t.status === 'completed').reduce((s, t) => s + Math.abs(t.amount_ngn), 0),
        usd_volume_24h: t24.filter((t) => t.status === 'completed').reduce((s, t) => s + Math.abs(t.amount_usd ?? 0), 0), failed_24h: t24.filter((t) => t.status === 'failed').length,
        pending_tx: d.txs.filter((t) => t.status === 'pending').length, open_holds: d.flags.filter((f) => f.status === 'open').length,
        frozen: d.profiles.filter((p) => p.frozen_at).length, staff_locked: Object.keys(d.locks).length, pending_adjustments: d.adjustments.filter((x) => x.status === 'pending').length,
        cooling_addresses: d.addresses.filter((x) => !x.removed_at && Date.parse(x.active_at) > Date.now()).length,
        logins_24h: d.logins.filter((l) => Date.parse(l.created_at) > since(1440)).length, new_devices_24h: d.logins.filter((l) => l.new_device && Date.parse(l.created_at) > since(1440)).length,
        rewards_total: d.rewards.reduce((s, r) => s + r.amount, 0), daily, kinds_7d: Object.values(kinds).sort((x, y) => y.count - x.count), recent: d.txs.slice(0, 8),
      };
    }
    case 'admin_users': {
      const q = String(a.q ?? '').toLowerCase().trim();
      let rows = d.profiles.filter((p) => !q || p.name.toLowerCase().includes(q) || p.email.includes(q) || p.phone.includes(q.replace(/\D/g, '') || '#') || p.account_number === q || p.referral_code.toLowerCase() === q);
      if (a.tier) rows = rows.filter((p) => p.tier === a.tier);
      if (a.status === 'frozen') rows = rows.filter((p) => p.frozen_at);
      if (a.status === 'active') rows = rows.filter((p) => !p.frozen_at);
      if (a.status === 'held') rows = rows.filter((p) => d.flags.some((f) => f.user_id === p.id && f.status === 'open'));
      rows = [...rows].sort((x, y) => y.created_at.localeCompare(x.created_at));
      return {
        total: rows.length,
        rows: rows.slice(a.off ?? 0, (a.off ?? 0) + (a.lim ?? 50)).map((p) => ({ ...p, ...d.wallets[p.id], last_login: d.logins.filter((l) => l.user_id === p.id).map((l) => l.created_at).sort().pop(), staff_locked: !!d.locks[p.id], open_holds: d.flags.filter((f) => f.user_id === p.id && f.status === 'open').length })),
      };
    }
    case 'admin_user': {
      const p = prof(a.u);
      return {
        profile: { ...p, last_login: d.logins.filter((l) => l.user_id === p.id).map((l) => l.created_at).sort().pop(), referred_by_name: d.profiles.find((x) => x.id === p.referred_by)?.name ?? null },
        wallet: { ngn: d.wallets[p.id].balance_ngn, usd: d.wallets[p.id].balance_usd, updated_at: d.wallets[p.id].updated_at, opened: true },
        lock: d.locks[p.id] ?? null,
        transactions: d.txs.filter((t) => t.user_id === p.id).slice(0, 100),
        holds: d.flags.filter((f) => f.user_id === p.id),
        devices: d.devices.filter((x) => x.user_id === p.id),
        logins: d.logins.filter((x) => x.user_id === p.id).sort((x, y) => y.created_at.localeCompare(x.created_at)),
        addresses: d.addresses.filter((x) => x.user_id === p.id),
        rewards: d.rewards.filter((x) => x.user_id === p.id),
        referrals: d.profiles.filter((x) => x.referred_by === p.id).map((x) => ({ id: x.id, name: x.name, created_at: x.created_at })),
        notes: d.notes.filter((x) => x.user_id === p.id),
        adjustments: d.adjustments.filter((x) => x.user_id === p.id),
        audit: d.audit.filter((x) => x.target_user === p.id),
      };
    }
    case 'admin_user_auth': {
      const p = prof(a.u);
      return { email: p.email, last_sign_in_at: d.logins.filter((l) => l.user_id === p.id).map((l) => l.created_at).sort().pop(), email_confirmed_at: p.created_at, has_2fa: p.tier === 3 };
    }
    case 'admin_freeze': {
      const p = prof(a.u);
      const why = reason(a.reason);
      p.frozen_at ??= now;
      p.frozen_reason = 'Frozen by Knock: ' + why;
      d.locks[p.id] = { user_id: p.id, reason: why, locked_by: ME.user_id, locked_at: now };
      d.devices.filter((x) => x.user_id === p.id).forEach((x) => (x.revoked_at ??= now));
      audit('customer.frozen', p.id, null, why);
      return null;
    }
    case 'admin_unfreeze': {
      const p = prof(a.u);
      const why = reason(a.reason);
      p.frozen_at = null;
      p.frozen_reason = null;
      delete d.locks[p.id];
      audit('customer.unfrozen', p.id, null, why);
      return null;
    }
    case 'admin_signout_devices': {
      const p = prof(a.u);
      const why = reason(a.reason);
      const xs = d.devices.filter((x) => x.user_id === p.id && !x.revoked_at);
      xs.forEach((x) => (x.revoked_at = now));
      audit('customer.signed_out', p.id, null, why, { devices: xs.length });
      return xs.length;
    }
    case 'admin_set_tier': {
      const p = prof(a.u);
      const why = reason(a.reason);
      audit('customer.tier_changed', p.id, null, why, { from: p.tier, to: a.new_tier });
      p.tier = a.new_tier;
      return null;
    }
    case 'admin_add_note': {
      const p = prof(a.u);
      if (String(a.body ?? '').trim().length < 2) fail('bad', 'Write a note first.');
      d.notes.unshift({ id: Date.now(), user_id: p.id, staff_email: ME.email, body: String(a.body).trim(), created_at: now });
      audit('customer.note_added', p.id, null, null);
      return null;
    }
    case 'admin_remove_address': {
      const x = d.addresses.find((y) => y.id === a.address_id && !y.removed_at) ?? fail('not_found', 'That address is already removed.');
      const why = reason(a.reason);
      x.removed_at = now;
      audit('address.removed', x.user_id, x.address ?? x.account, why);
      return null;
    }
    case 'admin_transactions': {
      const q = String(a.q ?? '').toLowerCase().trim();
      const days = Number(a.days ?? 30);
      let rows = d.txs.filter((t) => Date.parse(t.created_at) > Date.now() - days * 86400000);
      if (a.kind) rows = rows.filter((t) => t.kind === a.kind);
      if (a.status) rows = rows.filter((t) => t.status === a.status);
      if (q) rows = rows.filter((t) => (t.ref ?? '').toLowerCase().includes(q) || t.id === q || t.title.toLowerCase().includes(q) || (t.name ?? '').toLowerCase().includes(q) || t.account_number === q || JSON.stringify(t.details).toLowerCase().includes(q));
      const done = rows.filter((t) => t.status === 'completed');
      return { total: rows.length, ngn: done.reduce((s, t) => s + t.amount_ngn, 0), usd: done.reduce((s, t) => s + (t.amount_usd ?? 0), 0), kinds: [...new Set(d.txs.map((t) => t.kind))], rows: rows.slice(a.off ?? 0, (a.off ?? 0) + (a.lim ?? 100)) };
    }
    case 'admin_holds':
      return d.flags.filter((f) => !a.status || f.status === a.status).map((f) => {
        const t = d.txs.find((x) => x.id === f.tx_id);
        const p = d.profiles.find((x) => x.id === f.user_id)!;
        return { ...f, name: p.name, account_number: p.account_number, tier: p.tier, frozen_at: p.frozen_at, title: t?.title, details: t?.details, ref: t?.ref };
      });
    case 'admin_release_hold':
    case 'admin_cancel_hold': {
      const f = d.flags.find((x) => x.id === a.flag_id);
      if (!f || f.status !== 'open') fail('gone', 'This hold is no longer open.');
      const why = reason(a.reason);
      if (fn === 'admin_release_hold' && d.locks[f!.user_id]) fail('locked', 'This customer is frozen by Knock. Unfreeze them first.');
      const t = d.txs.find((x) => x.id === f!.tx_id);
      f!.status = fn === 'admin_release_hold' ? 'released' : 'cancelled';
      f!.resolved_at = now;
      if (t) t.status = fn === 'admin_release_hold' ? 'completed' : 'failed';
      if (fn === 'admin_cancel_hold' && t) {
        d.wallets[t.user_id].balance_ngn -= Math.min(t.amount_ngn, 0);
        d.wallets[t.user_id].balance_usd -= Math.min(t.amount_usd ?? 0, 0);
      }
      audit(fn === 'admin_release_hold' ? 'hold.released' : 'hold.cancelled', f!.user_id, f!.tx_id, why, { rules: f!.rules });
      return null;
    }
    case 'admin_withdrawals':
      return { rows: d.txs.filter((t) => ['withdrawal', 'usd_cashout', 'usd_send'].includes(t.kind) && (!a.status || t.status === a.status)).slice(0, 300), addresses: d.addresses.filter((x) => !x.removed_at).map(withUser) };
    case 'admin_adjustments':
      return d.adjustments.filter((x) => !a.status || x.status === a.status);
    case 'admin_request_adjustment': {
      const p = prof(a.u);
      const why = reason(a.reason);
      const amount = round(Number(a.amount));
      if (!amount) fail('bad', 'Enter an amount (negative to take money out).');
      const x = { id: uuid(), user_id: p.id, currency: a.currency, amount, reason: why, status: 'pending', requested_by: ME.user_id, requested_email: ME.email, requested_at: now, name: p.name, account_number: p.account_number };
      d.adjustments.unshift(x);
      audit('adjustment.requested', p.id, x.id, why, { currency: a.currency, amount });
      return x.id;
    }
    case 'admin_decide_adjustment': {
      const x = d.adjustments.find((y) => y.id === a.adj_id);
      if (!x || x.status !== 'pending') fail('gone', 'This adjustment was already decided.');
      if (x!.requested_by === ME.user_id) fail('four_eyes', 'Someone else must approve an adjustment you requested.');
      x!.decided_email = ME.email;
      x!.decided_at = now;
      x!.decision_note = a.note;
      if (!a.approve) {
        x!.status = 'rejected';
        audit('adjustment.rejected', x!.user_id, x!.id, a.note);
        return null;
      }
      const w = d.wallets[x!.user_id];
      const f = x!.currency === 'NGN' ? 'balance_ngn' : 'balance_usd';
      if (w[f] + x!.amount < 0) fail('balance', `The customer only has ${x!.currency} ${w[f]}. This would make the balance negative.`);
      w[f] = round(w[f] + x!.amount);
      x!.status = 'applied';
      const p = prof(x!.user_id);
      d.txs.unshift({ user_id: p.id, id: 'tx_' + hex(8), ref: 'KNA' + hex(9).toUpperCase(), kind: 'adjustment', title: x!.amount > 0 ? 'Credit from Knock' : 'Correction by Knock', amount_ngn: x!.currency === 'NGN' ? x!.amount : 0, amount_usd: x!.currency === 'USD' ? x!.amount : null, status: 'completed', details: [['Reason', x!.reason]], created_at: now, name: p.name, account_number: p.account_number });
      audit('adjustment.applied', x!.user_id, x!.id, a.note, { currency: x!.currency, amount: x!.amount });
      return null;
    }
    case 'admin_rewards': {
      const byKind: Row = {};
      d.rewards.forEach((r) => {
        const k = (byKind[r.kind] ??= { count: 0, amount: 0 });
        k.count++;
        k.amount += r.amount;
      });
      const top = d.profiles.map((p) => ({ id: p.id, name: p.name, referral_code: p.referral_code, referred: d.profiles.filter((x) => x.referred_by === p.id).length, earned: d.rewards.filter((r) => r.user_id === p.id && r.kind === 'referral').reduce((s, r) => s + r.amount, 0) })).filter((x) => x.referred).sort((x, y) => y.referred - x.referred);
      return { total: d.rewards.reduce((s, r) => s + r.amount, 0), by_kind: byKind, referred_users: d.profiles.filter((p) => p.referred_by).length, top, rows: [...d.rewards].sort((x, y) => y.created_at.localeCompare(x.created_at)) };
    }
    case 'admin_security_activity': {
      const ips: Record<string, Set<string>> = {};
      d.logins.forEach((l) => (ips[l.ip] ??= new Set()).add(l.user_id));
      return {
        logins: [...d.logins].sort((x, y) => y.created_at.localeCompare(x.created_at)).slice(0, 200).map(withUser),
        frozen: d.profiles.filter((p) => p.frozen_at).map((p) => ({ id: p.id, name: p.name, account_number: p.account_number, frozen_at: p.frozen_at, frozen_reason: p.frozen_reason, lock_reason: d.locks[p.id]?.reason, locked_at: d.locks[p.id]?.locked_at, locked_by: d.locks[p.id] ? d.staff.find((s) => s.user_id === d.locks[p.id].locked_by)?.email : null })),
        shared_ips: Object.entries(ips).filter(([, s]) => s.size > 1).map(([ip, s]) => ({ ip, users: s.size, last_at: d.logins.filter((l) => l.ip === ip).map((l) => l.created_at).sort().pop() })),
      };
    }
    case 'config_list':
      return d.config;
    case 'admin_config_set': {
      const c = d.config.find((x) => x.key === a.k) ?? fail('not_found', 'Unknown setting.');
      const why = reason(a.reason);
      if (typeof c.value !== typeof a.v) fail('bad', `That setting needs a ${typeof c.value} value.`);
      audit('config.changed', null, c.key, why, { from: c.value, to: a.v });
      c.value = a.v;
      c.updated_at = now;
      c.updated_by = ME.email;
      return null;
    }
    case 'admin_audit': {
      const q = String(a.q ?? '').toLowerCase();
      return d.audit.filter((x) => !q || JSON.stringify(x).toLowerCase().includes(q));
    }
    case 'admin_staff':
      return { staff: d.staff, invites: d.invites };
    case 'admin_staff_2fa':
      return Object.fromEntries(d.staff.map((s) => [s.user_id, true]));
    case 'admin_invite_staff': {
      const em = String(a.email ?? '').toLowerCase().trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) fail('bad', 'Enter a valid email.');
      d.invites = d.invites.filter((i) => i.email !== em);
      d.invites.unshift({ email: em, role: a.role, invited_by: ME.user_id, created_at: now, expires_at: new Date(Date.now() + 7 * 86400000).toISOString() });
      audit('staff.invited', null, em, null, { role: a.role });
      return null;
    }
    case 'admin_revoke_invite':
      d.invites = d.invites.filter((i) => i.email !== a.email);
      audit('staff.invite_revoked', null, String(a.email), null);
      return null;
    case 'admin_set_staff': {
      const s = d.staff.find((x) => x.user_id === a.staff_id) ?? fail('not_found', 'No staff member with that id.');
      if (s.user_id === ME.user_id && (a.role !== 'owner' || !a.active)) fail('bad', 'You cannot remove your own owner access.');
      audit('staff.changed', null, s.email, null, { role_from: s.role, role_to: a.role, active_from: s.active, active_to: a.active });
      s.role = a.role;
      s.active = a.active;
      return null;
    }
    default:
      return fail('missing', 'Not available in sample data.');
  }
}

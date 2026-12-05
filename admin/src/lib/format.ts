const TZ = 'Africa/Lagos';

export const naira = (n: number | null | undefined, opts: { sign?: boolean; short?: boolean } = {}) => {
  const v = Number(n ?? 0);
  const sign = opts.sign && v > 0 ? '+' : v < 0 ? '−' : '';
  const a = Math.abs(v);
  if (opts.short && a >= 1e6) return `${sign}₦${(a / 1e6).toFixed(a >= 1e8 ? 0 : 1)}m`;
  if (opts.short && a >= 1e4) return `${sign}₦${(a / 1e3).toFixed(0)}k`;
  return `${sign}₦${a.toLocaleString('en-NG', { minimumFractionDigits: a % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
};

export const usd = (n: number | null | undefined, opts: { sign?: boolean } = {}) => {
  const v = Number(n ?? 0);
  const sign = opts.sign && v > 0 ? '+' : v < 0 ? '−' : '';
  return `${sign}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/** A transaction's amount: Naira, dollars, or both for a swap. */
export const txAmount = (ngn: number, usdAmt: number | null | undefined) => {
  const parts: string[] = [];
  if (Number(ngn)) parts.push(naira(ngn, { sign: true }));
  if (usdAmt != null && Number(usdAmt)) parts.push(usd(usdAmt, { sign: true }));
  return parts.join(' · ') || '₦0';
};

export const dt = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

export const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' }) : '—');

export const ago = (iso?: string | null) => {
  if (!iso) return '—';
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 0) {
    const f = -s;
    if (f < 3600) return `in ${Math.ceil(f / 60)} min`;
    if (f < 86400) return `in ${Math.round(f / 3600)} h`;
    return `in ${Math.round(f / 86400)} d`;
  }
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`;
  return day(iso);
};

const KINDS: Record<string, string> = {
  deposit: 'Deposit', withdrawal: 'Withdrawal', transfer_in: 'Knock transfer in', transfer_out: 'Knock transfer out',
  usd_buy: 'Buy dollars', usd_sell: 'Sell dollars', usd_receive: 'Crypto received', usd_send: 'Crypto sent', usd_deposit: 'Crypto deposit',
  usd_cashout: 'Dollar cash-out', usd_onramp: 'Naira to dollars', airtime: 'Airtime', data: 'Data', electricity: 'Electricity', cable: 'Cable TV',
  betting: 'Betting top-up', adjustment: 'Staff adjustment', reward: 'Reward', bill: 'Bill',
};
export const kindLabel = (k: string) => KINDS[k] ?? k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

const RULES: Record<string, string> = {
  large_amount: 'Large amount', new_device: 'New device', recent_security_change: 'Password or 2-step changed recently',
  velocity: 'Many withdrawals in an hour', pass_through: 'Money in, straight out', new_destination: 'New bank account',
};
export const ruleLabel = (r: string) => RULES[r] ?? r.replace(/_/g, ' ');

const ACTIONS: Record<string, string> = {
  'customer.viewed': 'Opened customer', 'customer.frozen': 'Froze account', 'customer.unfrozen': 'Unfroze account', 'customer.signed_out': 'Signed out devices',
  'customer.tier_changed': 'Changed tier', 'customer.note_added': 'Added note', 'address.removed': 'Removed saved address', 'hold.released': 'Released hold',
  'hold.cancelled': 'Cancelled held payment', 'adjustment.requested': 'Requested adjustment', 'adjustment.applied': 'Approved adjustment',
  'adjustment.rejected': 'Rejected adjustment', 'config.changed': 'Changed setting', 'staff.invited': 'Invited staff', 'staff.joined': 'Staff joined',
  'staff.invite_revoked': 'Revoked invite', 'staff.changed': 'Changed staff access',
};
export const actionLabel = (a: string) => ACTIONS[a] ?? a;

export const ROLES: Record<string, string> = {
  owner: 'Owner · everything, including staff',
  admin: 'Admin · all operations, approves adjustments',
  compliance: 'Compliance · KYC, holds, freezes, audit',
  finance: 'Finance · adjustments, rates and fees',
  support: 'Support · customers, freezes, devices',
  viewer: 'Viewer · read only',
};

export const initials = (name?: string | null) =>
  (name ?? '?')
    .replace(/[^\p{L}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';

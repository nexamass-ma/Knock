import { useState } from 'react';
import { depositLabel } from './Dollars';
import { tierRules } from '../lib/catalog';
import { sellRate, useRates } from '../lib/rates';
import { push } from '../lib/nav';
import { useCountUp } from '../lib/feel';
import { naira, toggleHideBalance, Tx, usd, User } from '../lib/store';
import { Avatar, copy, Empty, Mark, toast, tone } from '../ui/kit';
import { haptic } from '../lib/feel';
import { toggleDev } from '../lib/dev';
import { Icon } from '../ui/Icon';

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

const actions: [string, string, string, Record<string, string>?][] = [
  ['dollar', 'Buy', 'buyDollars'],
  ['send', 'Send', 'send'],
  ['download', 'Receive', 'receive'],
  ['globe', 'USD acct', 'foreign'],
  ['phone', 'Airtime', 'bill', { kind: 'airtime' }],
  ['wifi', 'Data', 'bill', { kind: 'data' }],
  ['bolt', 'Power', 'bill', { kind: 'electricity' }],
  ['receipt', 'Bills', 'billsHub'],
];

export function Home({ me }: { me: User }) {
  const pending = me.txs.filter((t) => t.status === 'pending' && t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const unread = me.notices.filter((n) => !n.read).length;
  const [view, setView] = useState<'ngn' | 'usd'>('ngn');
  const dollars = view === 'usd';
  useRates();
  const ngnShown = useCountUp(me.balance);
  const usdShown = useCountUp(me.usd);
  return (
    <div className="tab home">
      <header className="home-head">
        <div className="hello">
          <span>{greeting()}</span>
          <b>{me.name.split(' ')[0]}</b>
        </div>
        <button className="iconbtn bell" onClick={() => push('notifications')} aria-label={unread ? `${unread} new notifications` : 'Notifications'}>
          <Icon name="bell" />
          {unread > 0 && <i />}
        </button>
      </header>

      {me.frozenAt && (
        <button className="frozen-line" onClick={() => push('freeze')}>
          <Icon name="snow" size={18} />
          <span>Your account is frozen. Money can come in, nothing can leave.</span>
          <b>Unfreeze</b>
        </button>
      )}
      <section className="bal-card">
        <i className="bal-glow" aria-hidden="true" />
        <div className="seg" role="tablist" aria-label="Balance">
          <button role="tab" aria-selected={!dollars} className={dollars ? '' : 'on'} onClick={() => setView('ngn')}>
            Naira
          </button>
          <button role="tab" aria-selected={dollars} className={dollars ? 'on' : ''} onClick={() => setView('usd')}>
            Dollars
          </button>
        </div>
        <div className="bal-label">
          <span>{dollars ? 'Dollar balance' : 'Naira balance'}</span>
          <button onClick={toggleHideBalance} aria-label={me.hideBalance ? 'Show balance' : 'Hide balance'}>
            <Icon name={me.hideBalance ? 'eyeOff' : 'eye'} size={18} />
          </button>
        </div>
        <div className="bal">{me.hideBalance ? (dollars ? '$ •••••' : '₦ •••••') : dollars ? usd(usdShown) : naira(ngnShown)}</div>
        {dollars ? (
          <small className="bal-sub">≈ {me.hideBalance ? '•••' : naira(me.usd * sellRate(), 0)} at today's rate</small>
        ) : (
          pending > 0 && (
            <button className="incoming" onClick={() => push('historyAll')}>
              <Icon name="clock" size={14} /> {naira(pending, 0)} on the way
            </button>
          )
        )}
        <div className="bal-actions">
          <button className="ba-main" onClick={() => push(dollars ? 'buyDollars' : 'deposit')}>
            <Icon name="plus" size={18} /> {dollars ? 'Buy' : 'Add money'}
          </button>
          <button className="ba-alt" onClick={() => push(dollars ? 'sellDollars' : 'send')}>
            <Icon name={dollars ? 'arrowUpRight' : 'send'} size={18} /> {dollars ? 'Sell' : 'Send'}
          </button>
        </div>
      </section>

      <button className="acct-line" onClick={() => copy(me.accountNumber, 'Account number copied')}>
        <span>Your account number · 9PSB</span>
        <b>{me.accountNumber}</b>
        <Icon name="copy" size={15} />
      </button>

      {me.tier < 2 && (
        <button className="notice-line" onClick={() => push('verify')}>
          <i />
          <span>Verify your BVN and NIN to withdraw and raise your limits.</span>
          <b>Verify</b>
        </button>
      )}

      <section>
        <h2 className="sec">What would you like to do?</h2>
        <div className="qa-grid">
          {actions.map(([icon, label, route, params]) => (
            <button key={label} className="qa" onClick={() => push(route, params)}>
              <span className={`qa-ic ${tone(icon)}`}>
                <Icon name={icon} size={22} />
              </span>
              <span>{label}</span>
            </button>
          ))}
        </div>
      </section>

      <section>
        <div className="sec-row">
          <h2 className="sec">Recent activity</h2>
          {me.txs.length > 0 && <a onClick={() => push('historyAll')}>See all</a>}
        </div>
        {me.txs.length === 0 ? (
          <Empty icon="history" title="Nothing here yet" body="Add money or buy dollars, and your activity shows up here." />
        ) : (
          <TxList txs={me.txs.slice(0, 5)} hide={me.hideBalance} />
        )}
      </section>
    </div>
  );
}

const txIcon: Record<string, string> = {
  deposit: 'arrowDownLeft',
  withdrawal: 'arrowUpRight',
  giftcard_sell: 'tag',
  crypto_sell: 'bitcoin',
  crypto_buy: 'bitcoin',
  crypto_deposit: 'bitcoin',
  usd_buy: 'dollar',
  usd_sell: 'dollar',
  usd_cashout: 'arrowUpRight',
  usd_send: 'send',
  usd_onramp: 'bank',
  usd_deposit: 'download',
  usd_receive: 'globe',
  airtime: 'phone',
  data: 'wifi',
  electricity: 'bolt',
  cable: 'tv',
  betting: 'ball',
  gift_send: 'gift',
  transfer_out: 'send',
  transfer_in: 'arrowDownLeft',
  reward: 'sparkle',
};

const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '');

/** Dollar movements show in dollars, everything else in Naira. */
export function txAmount(t: Tx) {
  if (t.usd !== undefined) return sign(t.usd) + usd(Math.abs(t.usd));
  if (t.kind === 'crypto_deposit' && t.crypto) return `+${t.crypto.units} ${t.crypto.symbol}`;
  return sign(t.amount) + naira(Math.abs(t.amount));
}

export function txStatus(t: Tx) {
  if (t.deposit) return depositLabel[t.deposit.state];
  if (t.hold && t.status === 'pending') return 'On hold';
  if (t.cancelled) return 'Cancelled';
  return t.status === 'pending' ? 'Pending' : t.status === 'failed' ? 'Failed' : 'Successful';
}

export function TxList({ txs, hide }: { txs: Tx[]; hide?: boolean }) {
  return (
    <div className="txlist">
      {txs.map((t) => (
        <button key={t.id} className="tx" onClick={() => push('tx', { id: t.id })}>
          <span className={`tx-ic ${tone(txIcon[t.kind] ?? 'receipt')} ${(t.usd ?? t.amount) >= 0 ? 'in' : 'out'}`}>
            <Icon name={txIcon[t.kind] ?? 'receipt'} size={20} />
          </span>
          <span className="tx-main">
            <b>{t.title}</b>
            <small>{new Date(t.at).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</small>
          </span>
          <span className="tx-amt">
            <b className={(t.usd ?? t.amount) > 0 && t.status !== 'failed' ? 'pos' : ''}>{hide ? '••••' : txAmount(t)}</b>
            <small className={`st st-${t.status}${t.deposit?.state === 'REQUIRES_REVIEW' ? ' st-hold' : ''}`}>{txStatus(t)}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

export function Trade() {
  const hubs: [string, string, string, string][] = [
    ['dollar', 'Buy', 'Dollars, at a locked rate', 'buyDollars'],
    ['arrowUpRight', 'Sell', 'Dollars back to Naira', 'sellDollars'],
    ['download', 'Receive', 'USDT or USDC from any wallet', 'receive'],
    ['receipt', 'Bills', 'Airtime, data, power, TV, betting', 'billsHub'],
    ['trend', 'Rates', 'Live dollar rates today', 'rates'],
  ];
  return (
    <div className="tab">
      <h1 className="tab-title">Trade</h1>
      <div className="list-card">
        {hubs.map(([i, t, s, r]) => (
          <button key={t} className="list-item" onClick={() => push(r)}>
            <span className={`li-ic ${tone(i)}`}>
              <Icon name={i} />
            </span>
            <span className="li-main">
              <b>{t}</b>
              <small>{s}</small>
            </span>
            <Icon name="chevron" size={18} />
          </button>
        ))}
      </div>
    </div>
  );
}

const filters = ['All', 'Money in', 'Money out', 'Pending'] as const;
const periods = ['Any time', 'Today', '7 days', '30 days', '90 days'] as const;
const periodMs: Record<string, number> = { Today: 0, '7 days': 7, '30 days': 30, '90 days': 90 };

export function History({ me }: { me: User }) {
  const [f, setF] = useState<(typeof filters)[number]>('All');
  const [period, setPeriod] = useState<(typeof periods)[number]>('Any time');
  const [q, setQ] = useState('');
  const since = (() => {
    if (period === 'Any time') return 0;
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime() - periodMs[period] * 86_400_000;
  })();
  const needle = q.trim().toLowerCase();
  const txs = me.txs.filter(
    (t) =>
      (f === 'All' ? true : f === 'Money in' ? (t.usd ?? t.amount) > 0 : f === 'Money out' ? (t.usd ?? t.amount) < 0 : t.status === 'pending') &&
      t.at >= since &&
      (!needle || [t.title, t.ref, t.kind.replace('_', ' '), ...t.details.map((d) => d[1])].some((x) => x.toLowerCase().includes(needle)) || txAmount(t).replace(/[^\d.]/g, '').includes(needle.replace(/[^\d.]/g, '') || '§')),
  );
  // Group by day so long lists are easy to scan.
  const groups: [string, Tx[]][] = [];
  for (const t of txs) {
    const d = new Date(t.at);
    const today = new Date();
    const y = new Date(Date.now() - 86_400_000);
    const key = d.toDateString() === today.toDateString() ? 'Today' : d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' });
    const g = groups[groups.length - 1];
    if (g && g[0] === key) g[1].push(t);
    else groups.push([key, [t]]);
  }
  return (
    <div className="tab">
      <div className="hist-head">
        <h1 className="tab-title">History</h1>
        <button className="btn btn-secondary btn-sm" onClick={() => push('statement')}>
          <Icon name="download" size={16} /> Statement
        </button>
      </div>
      <MonthStrip me={me} />
      <label className="search">
        <Icon name="search" size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, reference or amount" type="search" />
      </label>
      <div className="chips scroll">
        {filters.map((x) => (
          <button key={x} className={`chip${x === f ? ' chip-on' : ''}`} onClick={() => setF(x)}>
            {x}
          </button>
        ))}
      </div>
      <div className="chips scroll">
        {periods.map((x) => (
          <button key={x} className={`chip sm${x === period ? ' chip-on' : ''}`} onClick={() => setPeriod(x)}>
            {x}
          </button>
        ))}
      </div>
      {txs.length === 0 ? (
        <Empty icon="history" title={me.txs.length ? 'No matches' : 'Nothing here yet'} body={me.txs.length ? 'Try another search or time range.' : 'Your transactions will appear here.'} />
      ) : (
        groups.map(([k, list]) => (
          <section key={k} className="day-group">
            <h3>{k}</h3>
            <TxList txs={list} hide={me.hideBalance} />
          </section>
        ))
      )}
    </div>
  );
}

export function Me({ me, onLogout }: { me: User; onLogout: () => void }) {
  return (
    <div className="tab">
      <h1 className="tab-title">Your profile</h1>
      <div className="profile-hero">
        <i className="bal-glow" aria-hidden="true" />
        <div className="profile-top">
          <span className="avatar-ring">
            <Avatar name={me.name} size={64} />
          </span>
          <div className="li-main">
            <b>{me.name}</b>
            <small>{me.email}</small>
          </div>
        </div>
        <div className="profile-stats">
          <button onClick={() => push('verify')}>
            <small>Level</small>
            <b>
              Tier {me.tier} <Icon name="shield" size={14} />
            </b>
          </button>
          <button onClick={() => copy(me.accountNumber, 'Account number copied')}>
            <small>Account · 9PSB</small>
            <b>
              {me.accountNumber} <Icon name="copy" size={14} />
            </b>
          </button>
        </div>
      </div>
      {me.tier < 2 && (
        <button className="notice-line" onClick={() => push('verify')}>
          <i />
          <span>Verify your identity to withdraw and raise your limits.</span>
          <b>Verify</b>
        </button>
      )}
      <h2 className="sec">Account</h2>
      <div className="list-card">
        {(
          [
            ['user', 'Country', 'Nigeria', null],
            ['phone', 'Phone number', me.phone, null],
            ['bank', 'Naira account', `${me.accountNumber} · 9PSB`, 'deposit'],
            ['globe', 'USD and EUR accounts', me.tier >= 2 ? (Object.keys(me.foreign).length ? Object.keys(me.foreign).join(' and ') + ' open' : 'Not opened yet') : 'Verify to open', 'foreign'],
            ['shield', 'Verification', `Tier ${me.tier} · ${tierRules[me.tier]?.name}`, 'verify'],
          ] as [string, string, string, string | null][]
        ).map(([i, t, v, r]) => (
          <button key={t} className={`list-item${r ? '' : ' static'}`} onClick={() => r && push(r)}>
            <span className={`li-ic ${tone(i)}`}>
              <Icon name={i} size={20} />
            </span>
            <span className="li-main">
              <small>{t}</small>
              <b>{v}</b>
            </span>
            {r && <Icon name="chevron" size={18} />}
          </button>
        ))}
      </div>
      <h2 className="sec">More</h2>
      <div className="list-card">
        {(
          [
            ['sparkle', 'Rewards and invites', 'rewards'],
            ['user', 'Saved recipients', 'recipients'],
            ['shield', 'Security', 'security'],
            ['trend', 'Current rates', 'rates'],
            ['help', 'Help & support', 'support'],
          ] as const
        ).map(([i, l, r]) => (
          <button key={l} className="list-item" onClick={() => push(r)}>
            <span className={`li-ic ${tone(i)}`}>
              <Icon name={i} size={20} />
            </span>
            <span className="li-main">
              <b>{l}</b>
            </span>
            <Icon name="chevron" size={18} />
          </button>
        ))}
        <button className="list-item danger" onClick={onLogout}>
          <span className={`li-ic ${tone('logout')}`}>
            <Icon name="logout" size={20} />
          </span>
          <span className="li-main">
            <b>Log out</b>
          </span>
        </button>
      </div>
      <DevTap />
    </div>
  );
}

/** Tap the version line five times to show or hide the sandbox tools. */
function DevTap() {
  const [n, setN] = useState(0);
  const tap = () => {
    const next = n + 1;
    if (next >= 5) {
      haptic('success');
      toast(toggleDev() ? 'Developer tools on' : 'Developer tools off');
      setN(0);
    } else setN(next);
  };
  return (
    <p className="tiny center ver" onClick={tap}>
      <Mark size={16} /> Knock web · sandbox, no real money moves
    </p>
  );
}

/** This month at a glance: money in and out, in Naira and dollars. */
function MonthStrip({ me }: { me: User }) {
  const start = new Date();
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  const month = me.txs.filter((t) => t.at >= start.getTime() && t.status !== 'failed');
  const sum = (dir: 1 | -1) => {
    let n = 0;
    let d = 0;
    for (const t of month) {
      if (t.usd !== undefined) {
        if (Math.sign(t.usd) === dir) d += Math.abs(t.usd);
      } else if (Math.sign(t.amount) === dir) n += Math.abs(t.amount);
    }
    return [n, d] as const;
  };
  const tile = (label: string, dir: 1 | -1) => {
    const [n, d] = sum(dir);
    return (
      <div className={`ms-tile ${dir > 0 ? 'ms-in' : 'ms-out'}`}>
        <span>
          <Icon name={dir > 0 ? 'arrowDownLeft' : 'arrowUpRight'} size={14} /> {label}
        </span>
        <b>{me.hideBalance ? '••••' : naira(n, 0)}</b>
        {d > 0 && <small>{me.hideBalance ? '••' : `+ ${usd(d)}`}</small>}
      </div>
    );
  };
  return (
    <div className="month-strip">
      <small className="ms-title">{start.toLocaleDateString('en-NG', { month: 'long' })} so far</small>
      <div className="ms-row">
        {tile('Money in', 1)}
        {tile('Money out', -1)}
      </div>
    </div>
  );
}

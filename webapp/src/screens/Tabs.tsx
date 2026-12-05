import { useState } from 'react';
import { cryptoAssets, cryptoSellNgnPerUsd, tierRules } from '../lib/catalog';
import { push } from '../lib/nav';
import { naira, toggleHideBalance, Tx, User } from '../lib/store';
import { Avatar, copy, Empty, Mark } from '../ui/kit';
import { Icon } from '../ui/Icon';

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

const actions: [string, string, string, Record<string, string>?][] = [
  ['tag', 'Sell gift card', 'sellGift'],
  ['bitcoin', 'Sell crypto', 'sellCrypto'],
  ['bag', 'Buy crypto', 'buyCrypto'],
  ['phone', 'Airtime', 'bill', { kind: 'airtime' }],
  ['wifi', 'Data', 'bill', { kind: 'data' }],
  ['receipt', 'Pay bills', 'billsHub'],
  ['gift', 'Send a gift', 'sendGift'],
  ['trend', 'Rates', 'rates'],
];

export function Home({ me }: { me: User }) {
  const pending = me.txs.filter((t) => t.status === 'pending' && t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const unread = me.notices.filter((n) => !n.read).length;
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

      <section className="bal-card">
        <div className="bal-label">
          <span>Naira balance</span>
          <button onClick={toggleHideBalance} aria-label={me.hideBalance ? 'Show balance' : 'Hide balance'}>
            <Icon name={me.hideBalance ? 'eyeOff' : 'eye'} size={18} />
          </button>
        </div>
        <div className="bal">{me.hideBalance ? '₦ •••••' : naira(me.balance)}</div>
        {pending > 0 && (
          <button className="incoming" onClick={() => push('historyAll')}>
            <Icon name="clock" size={14} /> {naira(pending, 0)} on the way
          </button>
        )}
        <div className="bal-actions">
          <button className="ba-main" onClick={() => push('deposit')}>
            <Icon name="plus" size={18} /> Add money
          </button>
          <button className="ba-alt" onClick={() => push('withdraw')}>
            <Icon name="arrowUpRight" size={18} /> Withdraw
          </button>
        </div>
      </section>

      <button className="acct-line" onClick={() => copy(me.accountNumber, 'Account number copied')}>
        <span>9PSB account</span>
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
              <span className="qa-ic">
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
          <Empty icon="history" title="Nothing here yet" body="Add money or sell a gift card, and your activity shows up here." />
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
  airtime: 'phone',
  data: 'wifi',
  electricity: 'bolt',
  cable: 'tv',
  betting: 'ball',
  gift_send: 'gift',
};

export function TxList({ txs, hide }: { txs: Tx[]; hide?: boolean }) {
  return (
    <div className="txlist">
      {txs.map((t) => (
        <button key={t.id} className="tx" onClick={() => push('tx', { id: t.id })}>
          <span className={`tx-ic ${t.amount >= 0 ? 'in' : 'out'}`}>
            <Icon name={txIcon[t.kind] ?? 'receipt'} size={20} />
          </span>
          <span className="tx-main">
            <b>{t.title}</b>
            <small>{new Date(t.at).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</small>
          </span>
          <span className="tx-amt">
            <b className={t.amount > 0 ? 'pos' : ''}>
              {hide ? '••••' : t.kind === 'crypto_deposit' && t.crypto ? `+${t.crypto.units} ${t.crypto.symbol}` : (t.amount > 0 ? '+' : t.amount < 0 ? '−' : '') + naira(Math.abs(t.amount))}
            </b>
            <small className={`st st-${t.status}`}>{t.status === 'pending' ? 'Pending' : t.status === 'failed' ? 'Failed' : 'Successful'}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

export function Trade({ me }: { me: User }) {
  const holdings = cryptoAssets.filter((a) => (me.crypto[a.symbol] ?? 0) > 0);
  const hubs: [string, string, string, string][] = [
    ['tag', 'Sell gift card', 'Apple, Amazon, Steam and more', 'sellGift'],
    ['bitcoin', 'Sell crypto', 'BTC, ETH, USDT, USDC, SOL', 'sellCrypto'],
    ['bag', 'Buy crypto', 'Pay from your Naira balance', 'buyCrypto'],
    ['gift', 'Send gift card', 'Pay in Naira, they get it by email', 'sendGift'],
    ['trend', 'Current rates', 'Gift card and crypto rates today', 'rates'],
  ];
  return (
    <div className="tab">
      <h1 className="tab-title">Trade</h1>
      <div className="list-card">
        {hubs.map(([i, t, s, r]) => (
          <button key={t} className="list-item" onClick={() => push(r)}>
            <span className="li-ic">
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
      <h2 className="sec">Crypto wallet</h2>
      {holdings.length === 0 ? (
        <Empty icon="bitcoin" title="No crypto yet" body="Buy crypto, or deposit to your Knock address from Sell crypto." />
      ) : (
        <div className="list-card">
          {holdings.map((a) => (
            <button key={a.symbol} className="list-item" onClick={() => push('sellCrypto', { symbol: a.symbol })}>
              <span className="coin-ic" style={{ background: a.color }}>
                {a.glyph}
              </span>
              <span className="li-main">
                <b>{a.name}</b>
                <small>
                  {me.crypto[a.symbol]} {a.symbol}
                </small>
              </span>
              <span className="li-val">≈ {naira(me.crypto[a.symbol] * a.usd * cryptoSellNgnPerUsd, 0)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const filters = ['All', 'Money in', 'Money out', 'Pending'] as const;

export function History({ me }: { me: User }) {
  const [f, setF] = useState<(typeof filters)[number]>('All');
  const txs = me.txs.filter((t) => (f === 'All' ? true : f === 'Money in' ? t.amount > 0 : f === 'Money out' ? t.amount < 0 : t.status === 'pending'));
  return (
    <div className="tab">
      <h1 className="tab-title">History</h1>
      <div className="chips">
        {filters.map((x) => (
          <button key={x} className={`chip${x === f ? ' chip-on' : ''}`} onClick={() => setF(x)}>
            {x}
          </button>
        ))}
      </div>
      {txs.length === 0 ? <Empty icon="history" title="Nothing here yet" body="Your transactions will appear here." /> : <TxList txs={txs} />}
    </div>
  );
}

export function Me({ me, onLogout }: { me: User; onLogout: () => void }) {
  return (
    <div className="tab">
      <h1 className="tab-title">Your profile</h1>
      <div className="profile-row">
        <Avatar name={me.name} size={60} />
        <div className="li-main">
          <span className="tier-badge">Tier {me.tier}</span>
          <b>{me.name}</b>
          <small>{me.email}</small>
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
            ['shield', 'Verification', `Tier ${me.tier} · ${tierRules[me.tier]?.name}`, 'verify'],
          ] as [string, string, string, string | null][]
        ).map(([i, t, v, r]) => (
          <button key={t} className={`list-item${r ? '' : ' static'}`} onClick={() => r && push(r)}>
            <span className="li-ic">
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
            ['gift', 'Send a gift card', 'sendGift'],
            ['trend', 'Current rates', 'rates'],
            ['help', 'Help & support', 'support'],
          ] as const
        ).map(([i, l, r]) => (
          <button key={l} className="list-item" onClick={() => push(r)}>
            <span className="li-ic">
              <Icon name={i} size={20} />
            </span>
            <span className="li-main">
              <b>{l}</b>
            </span>
            <Icon name="chevron" size={18} />
          </button>
        ))}
        <button className="list-item danger" onClick={onLogout}>
          <span className="li-ic">
            <Icon name="logout" size={20} />
          </span>
          <span className="li-main">
            <b>Log out</b>
          </span>
        </button>
      </div>
      <p className="tiny center">
        <Mark size={16} /> Knock web · sandbox, no real money moves
      </p>
    </div>
  );
}

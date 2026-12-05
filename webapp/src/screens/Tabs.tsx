import { useEffect, useState } from 'react';
import { cryptoAssets, cryptoSellNgnPerUsd, tierRules } from '../lib/catalog';
import { push } from '../lib/nav';
import { naira, toggleHideBalance, Tx, User } from '../lib/store';
import { Avatar, Empty, Mark, toast } from '../ui/kit';
import { Icon } from '../ui/Icon';

const promos = [
  { title: 'Sell gift cards', accent: 'for Naira, fast.', body: 'Apple, Amazon, Steam and more. Paid in minutes.', route: 'sellGift', tone: 'g' },
  { title: 'Airtime & data.', accent: 'Sorted.', body: 'Top up any network in a couple of taps.', route: 'billsHub', tone: 'o' },
  { title: 'Just ask Knock.', accent: 'One conversation.', body: 'Say what you want. Knock prices it, you approve.', route: 'assistant', tone: 'd' },
];

export function Home({ me }: { me: User }) {
  const pending = me.txs.filter((t) => t.status === 'pending' && t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const unread = me.notices.filter((n) => !n.read).length;
  const [slide, setSlide] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSlide((x) => (x + 1) % promos.length), 4500);
    return () => clearInterval(t);
  }, []);
  const actions: [string, string, string, string, Record<string, string>?][] = [
    ['tag', 'Sell Gift Card', 'g', 'sellGift'],
    ['bitcoin', 'Sell Crypto', 'o', 'sellCrypto'],
    ['phone', 'Airtime', 'g', 'bill', { kind: 'airtime' }],
    ['wifi', 'Data', 'o', 'bill', { kind: 'data' }],
    ['receipt', 'Pay Bills', 'g', 'billsHub'],
    ['gift', 'Send Gift', 'o', 'sendGift'],
    ['trend', 'Rates', 'g', 'rates'],
    ['card', 'Dollar Card', 'o', 'soon'],
  ];
  const p = promos[slide];
  return (
    <div className="tab home">
      <header className="home-head">
        <Avatar name={me.name} size={42} />
        <div className="hello">
          <span>Hello 👋</span>
          <b>{me.name}</b>
        </div>
        <button className="iconbtn" onClick={() => push('support')} aria-label="Help">
          <Icon name="help" />
        </button>
        <button className="iconbtn bell" onClick={() => push('notifications')} aria-label="Notifications">
          <Icon name="bell" />
          {unread > 0 && <i />}
        </button>
      </header>

      <section className="bal-card">
        <div className="bal-top">
          <span className="pill-glass">Naira balance</span>
          <button className="iconbtn light" onClick={() => push('historyAll')} aria-label="History">
            <Icon name="history" size={20} />
          </button>
        </div>
        <div className="bal-row">
          <div className="bal">{me.hideBalance ? '₦••••••' : naira(me.balance)}</div>
          <button className="iconbtn light" onClick={toggleHideBalance} aria-label={me.hideBalance ? 'Show balance' : 'Hide balance'}>
            <Icon name={me.hideBalance ? 'eyeOff' : 'eye'} size={20} />
          </button>
        </div>
        {pending > 0 ? (
          <span className="incoming">
            <Icon name="clock" size={14} /> {naira(pending, 0)} incoming
          </span>
        ) : (
          <span className="bal-sub">Available to spend</span>
        )}
      </section>

      <div className="act-row">
        <button onClick={() => push('deposit')}>
          <Icon name="arrowDownLeft" size={18} /> Deposit
        </button>
        <button onClick={() => push('withdraw')}>
          <Icon name="arrowUpRight" size={18} /> Withdraw
        </button>
        <button onClick={() => push('buyCrypto')}>
          <Icon name="trade" size={18} /> Crypto
        </button>
      </div>

      <button className="acct-strip" onClick={() => push('deposit')}>
        <span className="flag">🇳🇬</span>
        <span className="li-main">
          <small>NGN account · 9PSB</small>
          <b>{me.accountNumber}</b>
        </span>
        <span className="pill-btn">Add money</span>
      </button>

      <button className={`promo promo-${p.tone}`} key={slide} onClick={() => push(p.route)}>
        <div>
          <b>
            {p.title} <em>{p.accent}</em>
          </b>
          <p>{p.body}</p>
        </div>
        <Mark size={64} white />
      </button>
      <div className="dots small">
        {promos.map((_, k) => (
          <span key={k} className={k === slide ? 'on' : ''} onClick={() => setSlide(k)} />
        ))}
      </div>

      {me.tier < 2 && (
        <button className="tier-card" onClick={() => push('verify')}>
          <Icon name="shield" size={26} className="orange" />
          <div>
            <b>Complete your KYC</b>
            <p>You are on Tier {me.tier}. Verify to unlock withdrawals and higher limits.</p>
          </div>
          <Icon name="chevron" size={18} />
        </button>
      )}

      <h2 className="sec">Quick actions</h2>
      <div className="qa-grid boxed">
        {actions.map(([icon, label, tone, route, params]) => (
          <button key={label} className="qa" onClick={() => (route === 'soon' ? toast('Dollar card is coming soon') : push(route, params))}>
            <span className={`qa-ic qa-${tone}`}>
              <Icon name={icon} size={22} />
              {route === 'soon' && <em className="soon">SOON</em>}
            </span>
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="sec-row">
        <h2 className="sec">Recent activity</h2>
        {me.txs.length > 0 && <a onClick={() => push('historyAll')}>See all</a>}
      </div>
      {me.txs.length === 0 ? (
        <Empty icon="history" title="No transactions yet" body="Deposit Naira or sell a gift card to get started." />
      ) : (
        <TxList txs={me.txs.slice(0, 5)} hide={me.hideBalance} />
      )}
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
        <button className="tier-card kyc" onClick={() => push('verify')}>
          <Icon name="shield" size={26} className="orange" />
          <div>
            <b>Complete your KYC</b>
            <p>Verify your identity to unlock all features and keep your account secure.</p>
          </div>
          <Icon name="chevron" size={18} />
        </button>
      )}
      <h2 className="sec">Profile information</h2>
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

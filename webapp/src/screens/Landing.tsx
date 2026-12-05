// Public website: the front door at "/". Sign up and log in lead into the app at "/app".
import { useEffect, useRef, useState } from 'react';
import { bg, photos } from '../lib/photos';
import { knockRates, rateLabel, useRates } from '../lib/rates';
import { naira, useMe } from '../lib/store';
import { Mark } from '../ui/kit';
import { Icon } from '../ui/Icon';

const go = (start?: 'signup' | 'login') => window.location.assign(start ? `/app?start=${start}` : '/app');

const faqs: [string, string][] = [
  ['What is Knock?', 'Knock is a Naira and dollar account in your browser. Hold dollars, buy and sell them at a locked rate, receive USDT and USDC, get paid in USD or EUR, sell gift cards and pay bills.'],
  ['How does the dollar balance work?', 'Your dollars are held as USDT or USDC, digital dollars that keep their value against the US dollar. Buy them with Naira at a locked rate, receive them from any wallet, and sell back to Naira when you need to.'],
  ['What is a locked rate?', 'Before you buy or sell, you see the exact rate and amount, and that rate is held for 30 seconds. If it runs out, you get a fresh rate before anything moves.'],
  ['Do I get my own account number?', 'Yes. Every customer gets a permanent Naira account number. Transfer to it from any Nigerian bank and the money lands in your balance.'],
  ['Who can open a USD or EUR account?', 'Verified customers (Tier 2: BVN and NIN). Share the details to get paid from abroad, and the money arrives in your dollar balance.'],
  ['Do I need to download an app?', 'No. Knock runs in your phone browser. Tap "Add to Home screen" and it opens full-screen like any other app.'],
  ['Will I need to complete KYC?', 'You can sign up and start with Tier 1 straight away. To withdraw to a bank, open USD or EUR accounts and raise your limits, verify your BVN and NIN. It takes a minute.'],
  ['Is Knock live?', 'Not yet. This is a preview running on a sandbox, so no real money moves. Create an account to try every flow.'],
];

const sections: [string, string][] = [
  ['top', 'Knock'],
  ['features', 'What you can do'],
  ['how', 'How it works'],
  ['security', 'Security'],
  ['referral', 'Referral'],
  ['faq', 'FAQ'],
];

const features: [string, string, string][] = [
  ['Dollar savings', 'Hold dollars as USDT or USDC. Cash out to Naira when you need it.', 'dollar'],
  ['Instant buy and sell', 'See the exact rate, held for 30 seconds, before you confirm.', 'trend'],
  ['Your own account number', 'A permanent Naira account number. Fund it from any bank.', 'bank'],
  ['USD and EUR accounts', 'Get paid from abroad, straight into your dollar balance.', 'globe'],
  ['Receive crypto, get Naira', 'Receive USDT or USDC, keep it in dollars or turn it into Naira.', 'download'],
  ['Gift cards and bills', 'Sell gift cards, buy airtime and data, pay power, TV and betting.', 'tag'],
];

export function Landing() {
  const me = useMe();
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState<number | null>(0);
  const [solid, setSolid] = useState(false);
  const [active, setActive] = useState(0);
  const [card, setCard] = useState(0);
  const row = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current!;
    const onScroll = () => {
      setSolid(el.scrollTop > window.innerHeight * 0.6);
      let k = 0;
      sections.forEach(([id], i) => {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top < window.innerHeight * 0.4) k = i;
      });
      setActive(k);
    };
    onScroll();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  const jump = (id: string) => {
    setMenu(false);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };
  const toCard = (i: number) => {
    const el = row.current?.children[i] as HTMLElement | undefined;
    if (el && row.current) row.current.scrollTo({ left: el.offsetLeft - row.current.offsetLeft, behavior: 'smooth' });
  };
  const onRow = () => {
    const r = row.current;
    if (!r) return;
    const w = (r.children[0] as HTMLElement | undefined)?.offsetWidth ?? 1;
    setCard(Math.min(features.length - 1, Math.round(r.scrollLeft / (w + 16))));
  };
  const start = () => go(me ? undefined : 'signup');

  return (
    <div className="site" ref={root}>
      <header className={`pill${solid ? ' solid' : ''}`}>
        <a className="pill-logo" href="/" aria-label="Knock home">
          <Mark size={26} />
        </a>
        <nav className="pill-links">
          <a onClick={() => jump('features')}>Features</a>
          <a onClick={() => jump('how')}>How it works</a>
          <a onClick={() => jump('security')}>Security</a>
          <a href="https://knock-business.vercel.app">Business</a>
          {!me && <a onClick={() => go('login')}>Log in</a>}
        </nav>
        <button className="pill-cta" onClick={start}>
          {me ? 'Open app' : 'Get started'}
        </button>
        <button className="pill-burger" onClick={() => setMenu(!menu)} aria-label="Menu" aria-expanded={menu}>
          <Icon name={menu ? 'close' : 'menu'} size={20} />
        </button>
      </header>
      {menu && (
        <nav className="pill-menu">
          {sections.slice(1).map(([id, label]) => (
            <a key={id} onClick={() => jump(id)}>
              {label}
            </a>
          ))}
          <a href="https://knock-business.vercel.app">Knock Business</a>
          {!me && <a onClick={() => go('login')}>Log in</a>}
        </nav>
      )}

      <section className="frame hero" id="top" style={bg(photos.hero.id)}>
        <KnockCard onTrade={start} />
        <div className="hero-copy">
          <span className="eyebrow">Naira and dollars, in one place</span>
          <h1>
            Money moves.
            <br />
            Make yours count.
          </h1>
          <p>Save in dollars, buy and sell at a locked rate, get paid from abroad, sell gift cards and pay bills. With a Naira account number that is yours for good.</p>
          <div className="hero-cta">
            <button className="btn-white" onClick={start}>
              {me ? 'Open the app' : 'Create free account'}
            </button>
            {!me && (
              <button className="btn-glass" onClick={() => go('login')}>
                I have an account
              </button>
            )}
          </div>
        </div>
        <FrameFoot active={active} jump={jump} />
      </section>

      <section className="frame field" id="features" style={bg(photos.field.id)}>
        <div className="field-copy">
          <span className="eyebrow">What you can do</span>
          <h2>
            Your money,
            <br />
            wherever life goes.
          </h2>
          <p>Everything Knock does, from one account. No download needed.</p>
        </div>
        <div className="card-row" ref={row} onScroll={onRow}>
          {features.map(([t, b, i]) => (
            <article key={t} className="paper">
              <h3>{t}</h3>
              <p>{b}</p>
              <span className="paper-ic">
                <Icon name={i} size={40} stroke={1.4} />
              </span>
              <button onClick={start}>
                Learn more <Icon name="arrowUpRight" size={16} />
              </button>
            </article>
          ))}
        </div>
        <div className="frame-foot">
          <div className="index">
            {features.map((_, i) => (
              <button key={i} className={i === card ? 'on' : ''} onClick={() => toCard(i)}>
                {String(i + 1).padStart(2, '0')}
              </button>
            ))}
            <small>{features[card][0]}</small>
          </div>
          <button className="scroll-hint" onClick={() => toCard(Math.min(features.length - 1, card + 1))}>
            <Icon name="arrowRight" size={16} />
            <span>
              Swipe
              <br />
              to explore
            </span>
          </button>
        </div>
      </section>

      <section className="plain" id="how">
        <span className="eyebrow dark">How it works</span>
        <h2>Three steps to get started.</h2>
        <div className="steps3">
          {(
            [
              ['Open your account', 'Sign up with your name, email and phone. Your permanent Naira account number is ready at once.'],
              ['Add money', 'Transfer from any Nigerian bank, receive USDT or USDC, or get paid in USD and EUR.'],
              ['Move it your way', 'Buy dollars, sell gift cards, pay bills. See the rate first, then confirm with your PIN.'],
            ] as const
          ).map(([t, b], k) => (
            <div key={t}>
              <span className="n">{String(k + 1).padStart(2, '0')}</span>
              <b>{t}</b>
              <p>{b}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="plain split" id="security">
        <div>
          <span className="eyebrow dark">Security</span>
          <h2>Nothing moves without you.</h2>
          <p className="lead">You see the rate and the exact amount before you confirm, and every move needs your PIN.</p>
        </div>
        <div className="sec-list">
          {(
            [
              ['shield', 'Your PIN on every move', 'Payments, trades and withdrawals only go through after you enter your PIN.'],
              ['user', 'Verified accounts', 'BVN and NIN checks before withdrawals and foreign accounts.'],
              ['bank', 'Trusted partners', 'Naira accounts with 9PSB. Dollars held as USDT and USDC with our stablecoin partner.'],
              ['check', 'Every naira recorded', 'Every movement has a reference and a receipt you can share.'],
            ] as const
          ).map(([i, t, b]) => (
            <div key={t}>
              <Icon name={i} size={22} />
              <span>
                <b>{t}</b>
                <p>{b}</p>
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="plain center-sec" id="referral">
        <span className="eyebrow dark">Referral</span>
        <h2>Refer friends and earn ₦5,000.</h2>
        <p className="lead">
          Invite a friend to Knock. When their completed trades pass $500, you get ₦5,000. New here? You also get a ₦100 bonus after your first completed trade.
        </p>
        <button className="btn-ink" onClick={start}>
          {me ? 'Open the app' : 'Join and start earning'}
        </button>
        <small className="tiny">Rewards are added to your bonus balance. Terms apply.</small>
      </section>

      <section className="biz-band">
        <div>
          <span className="eyebrow">Knock Business</span>
          <h2>Collect in stablecoins. Settle in Naira.</h2>
          <p>Accept USDT and USDC from customers anywhere, get paid out in Naira, and run it all from one team dashboard with payment links.</p>
        </div>
        <a className="btn-white" href="https://knock-business.vercel.app">
          Visit Knock Business <Icon name="arrowUpRight" size={16} />
        </a>
      </section>

      <section className="plain split" id="faq">
        <div>
          <span className="eyebrow dark">FAQ</span>
          <h2>Questions, answered.</h2>
          <p className="lead">
            Still stuck?{' '}
            <a href="https://wa.me/447575895007" target="_blank" rel="noopener noreferrer">
              Message us on WhatsApp
            </a>
            .
          </p>
        </div>
        <div className="faq">
          {faqs.map(([q, a], k) => (
            <div key={q} className={`faq-item${open === k ? ' open' : ''}`}>
              <button onClick={() => setOpen(open === k ? null : k)} aria-expanded={open === k}>
                <span>{q}</span>
                <Icon name="plus" size={18} />
              </button>
              {open === k && <p>{a}</p>}
            </div>
          ))}
        </div>
      </section>

      <section className="frame final" style={bg(photos.sky.id)}>
        <div className="glass final-card">
          <h2>Your money moves when you do.</h2>
          <p>Open your account in a minute. No download, no paperwork to start.</p>
          <button className="btn-white" onClick={start}>
            {me ? 'Open the app' : 'Create free account'}
          </button>
        </div>
      </section>

      <footer className="site-foot">
        <div className="foot-top">
          <a className="pill-logo" href="/">
            <Mark size={26} /> <b>Knock</b>
          </a>
          <div className="foot-links">
            {sections.slice(1).map(([id, label]) => (
              <a key={id} onClick={() => jump(id)}>
                {label}
              </a>
            ))}
            <a href="https://knock-business.vercel.app">Knock Business</a>
          </div>
        </div>
        <p>Support: +44 7575 895007 (phone and WhatsApp)</p>
        <p>Preview site running on a sandbox. No real money moves here.</p>
        <p>
          Photos on{' '}
          {Object.values(photos).map((ph, i) => (
            <span key={ph.id}>
              {i > 0 && ', '}
              <a href={`${ph.url}?utm_source=knock&utm_medium=referral`} target="_blank" rel="noopener noreferrer">
                {ph.by}
              </a>
            </span>
          ))}{' '}
          via{' '}
          <a href="https://unsplash.com/?utm_source=knock&utm_medium=referral" target="_blank" rel="noopener noreferrer">
            Unsplash
          </a>
          .
        </p>
        <p>© {new Date().getFullYear()} Knock. Built in Nigeria.</p>
      </footer>
    </div>
  );
}

function FrameFoot({ active, jump }: { active: number; jump: (id: string) => void }) {
  return (
    <div className="frame-foot">
      <div className="index">
        {sections.map(([id], i) => (
          <button key={id} className={i === active ? 'on' : ''} onClick={() => jump(id)}>
            {String(i + 1).padStart(2, '0')}
          </button>
        ))}
        <small>{sections[active][1]}</small>
      </div>
      <button className="scroll-hint" onClick={() => jump('features')}>
        <Icon name="arrowDown" size={16} />
        <span>
          Scroll
          <br />
          to explore
        </span>
      </button>
    </div>
  );
}

type Phase = 'closed' | 'in' | 'knock' | 'open';

/** The hero card: a hand knocks on the glass, and the card opens into a buy/sell preview. */
function KnockCard({ onTrade }: { onTrade: () => void }) {
  const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [phase, setPhase] = useState<Phase>(reduced ? 'open' : 'closed');
  const [taps, setTaps] = useState<number[]>([]);
  const [run, setRun] = useState(0);
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [asset, setAsset] = useState<'USDT' | 'USDC'>('USDT');
  const [left, setLeft] = useState(30);

  useEffect(() => {
    if (reduced) return;
    setPhase('closed');
    setTaps([]);
    const t = [
      setTimeout(() => setPhase('in'), 500),
      setTimeout(() => setPhase('knock'), 1000),
      setTimeout(() => setTaps((x) => [...x, Date.now()]), 1120),
      setTimeout(() => setTaps((x) => [...x, Date.now()]), 1430),
      setTimeout(() => setPhase('open'), 1900),
    ];
    return () => t.forEach(clearTimeout);
  }, [run, reduced]);

  useEffect(() => {
    if (phase !== 'open') return;
    setLeft(30);
    const t = setInterval(() => setLeft((x) => (x <= 1 ? 30 : x - 1)), 1000);
    return () => clearInterval(t);
  }, [phase, side, asset]);

  const open = phase === 'open';
  const buy = side === 'buy';
  const rs = useRates();
  const k = knockRates(asset);
  const rate = buy ? k.buy : k.sell;
  const tapping = phase === 'knock' && taps.length > 0;
  return (
    <div className="knock-stage">
      <div className={`glass kcard${open ? ' open' : ''}${tapping ? ' tap' : ''}`} key={taps.length} onClick={() => !open && setPhase('open')}>
        {!open ? (
          <div className="kc-closed">
            <Mark size={36} />
            <span>
              <b>Knock, knock.</b>
              <small>Your dollars are ready.</small>
            </span>
          </div>
        ) : (
          <div className="kc-open">
            <div className="kc-top">
              <div className="kc-seg" role="tablist" aria-label="Buy or sell">
                <button className={buy ? 'on' : ''} onClick={() => setSide('buy')}>
                  Buy
                </button>
                <button className={buy ? '' : 'on'} onClick={() => setSide('sell')}>
                  Sell
                </button>
              </div>
              <div className="kc-seg" role="tablist" aria-label="Asset">
                {(['USDT', 'USDC'] as const).map((a) => (
                  <button key={a} className={asset === a ? 'on' : ''} onClick={() => setAsset(a)}>
                    {a}
                  </button>
                ))}
              </div>
            </div>
            <div className="kc-amts">
              <small>{buy ? 'You get' : 'You sell'}</small>
              <b>$100.00 {asset}</b>
            </div>
            <div className="kc-rows">
              <span>{buy ? 'You pay' : 'You get'}</span>
              <b>{naira(rate * 100)}</b>
              <span>Rate</span>
              <b>{naira(rate)} per $1</b>
              <span>Fee</span>
              <b>₦0.00</b>
            </div>
            <small className="kc-src">{rateLabel(rs)}</small>
            <div className="kc-foot">
              <span title={rateLabel(rs)}>{k.live ? 'Live market rate' : 'Example rate'} · locked 0:{String(left).padStart(2, '0')}</span>
              <button className="btn-white" onClick={onTrade}>
                {buy ? 'Buy' : 'Sell'} {asset}
              </button>
            </div>
            {!reduced && (
              <button className="kc-replay" onClick={() => setRun((r) => r + 1)}>
                Knock again
              </button>
            )}
          </div>
        )}
        {taps.map((t) => (
          <span key={t} className="ripple" />
        ))}
      </div>
      {!reduced && <Fist phase={phase} />}
    </div>
  );
}

function Fist({ phase }: { phase: Phase }) {
  const cls = phase === 'in' ? 'in' : phase === 'knock' ? 'knock' : phase === 'open' ? 'out' : '';
  return (
    <svg className={`fist ${cls}`} viewBox="20 26 130 66" aria-hidden="true">
      <g stroke="rgba(17,24,20,.3)" strokeWidth="1.6" strokeLinejoin="round">
        <path d="M92 36 H160 V82 H92 Z" fill="#1d2320" stroke="none" />
        <path d="M44 28 H84 Q98 28 98 42 V76 Q98 90 84 90 H44 Z" fill="#fff" />
        <rect x="26" y="30" width="34" height="16" rx="8" fill="#fff" />
        <rect x="24" y="45" width="36" height="16" rx="8" fill="#fff" />
        <rect x="25" y="60" width="35" height="16" rx="8" fill="#fff" />
        <rect x="29" y="75" width="31" height="14" rx="7" fill="#fff" />
        <path d="M52 40 Q56 30 72 32 L86 36 Q92 40 88 46 Q84 50 76 48 L64 46" fill="#fff" />
      </g>
    </svg>
  );
}

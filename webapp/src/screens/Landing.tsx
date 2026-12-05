// Public website: the front door at "/". Sign up and log in lead into the app at "/app".
import { useState } from 'react';
import { useMe } from '../lib/store';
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

export function Landing() {
  const me = useMe();
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState<number | null>(0);
  const jump = (id: string) => {
    setMenu(false);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };
  return (
    <div className="site">
      <header className="site-head">
        <a className="site-logo" href="/">
          <Mark size={28} />
          <b>Knock</b>
        </a>
        <nav className="site-links">
          <a onClick={() => jump('how')}>How it works</a>
          <a onClick={() => jump('features')}>Features</a>
          <a onClick={() => jump('security')}>Security</a>
          <a onClick={() => jump('faq')}>FAQ</a>
          <a href="https://knock-business.vercel.app">Business</a>
        </nav>
        {me ? (
          <button className="site-login" onClick={() => go()}>
            Open app
          </button>
        ) : (
          <button className="site-login" onClick={() => go('login')}>
            Log in
          </button>
        )}
        <button className="iconbtn site-burger" onClick={() => setMenu(!menu)} aria-label="Menu" aria-expanded={menu}>
          <Icon name={menu ? 'close' : 'menu'} />
        </button>
      </header>
      {menu && (
        <nav className="site-menu">
          <a onClick={() => jump('how')}>How it works</a>
          <a onClick={() => jump('features')}>Features</a>
          <a onClick={() => jump('security')}>Security</a>
          <a onClick={() => jump('referral')}>Referral</a>
          <a onClick={() => jump('faq')}>FAQ</a>
          <a href="https://knock-business.vercel.app">Knock Business</a>
          <button className="btn btn-primary" onClick={() => go(me ? undefined : 'signup')}>
            {me ? 'Open app' : 'Create free account'}
          </button>
        </nav>
      )}

      <section className="site-hero">
        <div className="hero-text">
        <span className="badge">
          <i /> Built in Nigeria, for Nigeria
        </span>
        <h1>
          Money moves. <em>Make yours count.</em>
        </h1>
        <p>Save in dollars, buy and sell at a locked rate, get paid from abroad, sell gift cards and pay bills. With a Naira account number that is yours for good.</p>
        <div className="hero-cta">
          <button className="btn btn-primary" onClick={() => go(me ? undefined : 'signup')}>
            {me ? 'Open the app' : 'Create free account'}
          </button>
          {!me && (
            <button className="btn btn-secondary" onClick={() => go('login')}>
              I have an account
            </button>
          )}
        </div>
        <small className="hero-note">No download needed. Works in your phone browser.</small>
        </div>
        <PhonePreview />
      </section>

      <section className="site-sec" id="how">
        <span className="kicker">How it works</span>
        <h2>Three steps to get started.</h2>
        <p className="lead">Open an account in a minute. No download, no paperwork to start.</p>
        <div className="how">
          {(
            [
              ['user', 'Open your account', 'Sign up with your name, email and phone. Your permanent Naira account number is ready at once.'],
              ['bank', 'Add money', 'Transfer from any Nigerian bank, receive USDT or USDC, or get paid in USD and EUR.'],
              ['shield', 'Move it your way', 'Buy dollars, sell gift cards, pay bills. See the rate first, then confirm with your PIN.'],
            ] as const
          ).map(([i, t, b], k) => (
            <div key={t} className="how-step">
              <span className="how-n">{k + 1}</span>
              <Icon name={i} size={24} className="green" />
              <b>{t}</b>
              <p>{b}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="site-sec alt" id="features">
        <span className="kicker">Features</span>
        <h2>Everything in one place.</h2>
        <div className="feat-grid">
          {(
            [
              ['dollar', 'Dollar savings', 'Hold dollars as USDT or USDC and cash out to Naira when you need it.', 'g'],
              ['trend', 'Instant buy and sell', 'See the exact rate, locked for 30 seconds, before you confirm.', 'o'],
              ['bank', 'Your own account number', 'A permanent Naira account number. Fund it from any bank.', 'g'],
              ['globe', 'USD and EUR accounts', 'Get paid from abroad into your dollar balance. For verified customers.', 'o'],
              ['download', 'Receive crypto, get Naira', 'Receive USDT or USDC and keep it in dollars, or turn it into Naira on arrival.', 'g'],
              ['tag', 'Gift cards and bills', 'Sell gift cards, buy airtime and data, pay electricity, TV and betting.', 'o'],
            ] as const
          ).map(([i, t, b, tone]) => (
            <div key={t} className="feat">
              <span className={`qa-ic qa-${tone}`}>
                <Icon name={i} size={22} />
              </span>
              <b>{t}</b>
              <p>{b}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="site-sec" id="security">
        <span className="kicker">Security</span>
        <h2>Nothing moves without you.</h2>
        <p className="lead">You see the rate and the exact amount before you confirm, and every move needs your PIN.</p>
        <div className="benefits">
          {(
            [
              ['shield', 'Your PIN on every move', 'Payments, trades and withdrawals only go through after you enter your PIN.'],
              ['user', 'Verified accounts', 'BVN and NIN checks before withdrawals, as CBN rules require.'],
              ['bank', 'Trusted partners', 'Naira accounts with 9PSB. Dollars held as USDT and USDC with our stablecoin partner.'],
              ['check', 'Every naira recorded', 'Every movement has a reference and a receipt you can share.'],
            ] as const
          ).map(([i, t, b]) => (
            <div key={t} className="benefit">
              <Icon name={i} className="green" />
              <div>
                <b>{t}</b>
                <p>{b}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="site-sec alt" id="referral">
        <span className="kicker">Referral</span>
        <h2 className="center">Refer friends and earn ₦5,000</h2>
        <p className="lead center">
          Invite a friend to Knock. When their completed trades pass $500, you get ₦5,000. New here? You also get a ₦100 bonus after your first completed trade.
        </p>
        <button className="btn btn-primary" onClick={() => go(me ? undefined : 'signup')}>
          {me ? 'Open the app' : 'Join and start earning'}
        </button>
        <small className="tiny">Rewards are added to your bonus balance. Terms apply.</small>
      </section>

      <section className="site-biz">
        <div>
          <span className="kicker light">For business</span>
          <h2>Collect in stablecoins. Settle in Naira.</h2>
          <p>Accept USDT and USDC from customers anywhere, get paid out in Naira, and run it all from one team dashboard with payment links.</p>
        </div>
        <a className="btn btn-sm biz-btn" href="https://knock-business.vercel.app">
          Knock Business <Icon name="chevron" size={16} />
        </a>
      </section>

      <section className="site-sec" id="faq">
        <span className="kicker">FAQ</span>
        <h2>Questions, answered.</h2>
        <div className="faq">
          {faqs.map(([q, a], k) => (
            <div key={q} className={`faq-item${open === k ? ' open' : ''}`}>
              <button onClick={() => setOpen(open === k ? null : k)}>
                <span>{q}</span>
                <Icon name="chevron" size={18} />
              </button>
              {open === k && <p>{a}</p>}
            </div>
          ))}
        </div>
        <div className="support-cta">
          <Icon name="help" className="green" />
          <span>Need more help?</span>
          <a className="btn btn-sm btn-primary" href="https://wa.me/447575895007" target="_blank" rel="noopener noreferrer">
            Contact us
          </a>
        </div>
      </section>

      <section className="site-final">
        <h2>Your money moves when you do.</h2>
        <p>Open your account in a minute. No download, no paperwork to start.</p>
        <button className="btn biz-btn" onClick={() => go(me ? undefined : 'signup')}>
          {me ? 'Open the app' : 'Create free account'}
        </button>
      </section>

      <footer className="site-foot">
        <div className="foot-cols">
          <div>
            <b>Knock</b>
            <a onClick={() => jump('how')}>How it works</a>
            <a onClick={() => jump('features')}>Features</a>
            <a onClick={() => jump('security')}>Security</a>
            <a onClick={() => jump('referral')}>Referral</a>
            <a onClick={() => jump('faq')}>FAQ</a>
          </div>
          <div>
            <b>Get started</b>
            <a onClick={() => go('signup')}>Create account</a>
            <a onClick={() => go('login')}>Log in</a>
            <a href="https://knock-business.vercel.app">Knock Business</a>
          </div>
        </div>
        <p>Support: +44 7575 895007 (phone and WhatsApp)</p>
        <p>Preview site running on a sandbox. No real money moves here.</p>
        <p>© {new Date().getFullYear()} Knock. Built in Nigeria.</p>
      </footer>
    </div>
  );
}

function PhonePreview() {
  return (
    <div className="phone" aria-hidden="true">
      <div className="phone-notch" />
      <div className="pp">
        <span className="pp-hi">Good morning, Ada</span>
        <div className="pp-bal">
          <div className="pp-seg">
            <b>Naira</b>
            <span>Dollars</span>
          </div>
          <small>Naira balance</small>
          <strong>₦248,500.00</strong>
          <div className="pp-acts">
            <span>Add money</span>
            <span>Withdraw</span>
          </div>
        </div>
        <div className="pp-quote">
          <small>Buy dollars</small>
          <div>
            <span>You pay</span>
            <b>₦158,500.00</b>
          </div>
          <div>
            <span>You get</span>
            <b className="green">$100.00</b>
          </div>
          <div>
            <span>Rate</span>
            <b>₦1,585.00 per $1</b>
          </div>
          <em>Rate locked · 0:24</em>
        </div>
        <div className="pp-row">
          <span>USDT received</span>
          <b className="green">+$250.00</b>
        </div>
        <div className="pp-row">
          <span>Apple gift card</span>
          <b className="green">+₦150,000.00</b>
        </div>
      </div>
    </div>
  );
}

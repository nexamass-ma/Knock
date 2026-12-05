// Public website: the front door at "/". Sign up and log in lead into the app at "/app".
import { useState } from 'react';
import { useMe } from '../lib/store';
import { Mark } from '../ui/kit';
import { Icon } from '../ui/Icon';

const go = (start?: 'signup' | 'login') => window.location.assign(start ? `/app?start=${start}` : '/app');

const faqs: [string, string][] = [
  ['How does Knock work?', 'Tell Knock what you want, like "sell my $100 Apple card" or "buy ₦2,000 MTN airtime". Knock shows you the price and what you get. Nothing moves until you approve with your PIN.'],
  ['What can I do on Knock?', 'Sell gift cards and crypto for Naira, buy crypto, buy airtime and data, pay electricity, cable TV and betting, and send gift cards. A virtual dollar card is coming soon.'],
  ['Do I need to download an app?', 'No. Knock runs in your phone browser. Tap "Add to Home screen" and it opens full-screen like any other app.'],
  ['Does Knock move my money automatically when I message it?', 'Never. Knock can understand what you want to do, but it cannot approve a transaction for you. Every payment, trade and withdrawal needs your 4-digit PIN.'],
  ['Which crypto does Knock support?', 'Bitcoin (BTC), Ethereum (ETH), Tether (USDT), USD Coin (USDC) and Solana (SOL).'],
  ['Will I need to complete KYC?', 'You can sign up and start with Tier 1 straight away. To withdraw to a bank and get higher limits, verify your BVN and NIN. It takes a minute.'],
  ['Where is my Naira kept?', 'Your Naira account is provided with our licensed banking partner, 9PSB. Crypto is processed by our licensed partner, Breet.'],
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
          Move money the way you <em>chat.</em>
        </h1>
        <p>Sell gift cards and crypto, pay bills and hold Naira, all by telling Knock what you want. You approve every move.</p>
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
        <PhoneChat />
      </section>

      <section className="site-sec" id="how">
        <span className="kicker">How it works</span>
        <h2>Tell Knock what you want to do.</h2>
        <p className="lead">Moving money should feel as simple as sending a message.</p>
        <div className="how">
          {(
            [
              ['chat', 'Say it or type it', 'Type what you want in your own words. No special commands to learn.'],
              ['tag', 'Knock prices it', 'You see the rate, the fee and exactly what you get, before anything happens.'],
              ['shield', 'You approve it', 'Enter your PIN and it’s done. Paid to your balance in minutes.'],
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
              ['tag', 'Sell gift cards', 'Apple, Amazon, Steam, Google Play and more, at locked rates.', 'g'],
              ['bitcoin', 'Buy & sell crypto', 'BTC, ETH, USDT, USDC and SOL for Naira.', 'o'],
              ['phone', 'Airtime & data', 'MTN, Airtel, Glo and 9mobile in a tap.', 'g'],
              ['bolt', 'Pay bills', 'Electricity, DStv, GOtv, StarTimes and betting.', 'o'],
              ['bank', 'Naira account', 'Your own account number with 9PSB. Deposit from any bank.', 'g'],
              ['card', 'Dollar card', 'A virtual USD card for shopping and subscriptions. Coming soon.', 'o'],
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
        <h2>Knock guides. You stay in control.</h2>
        <p className="lead">Knock can understand what you want to do. It can never approve a transaction for you.</p>
        <div className="benefits">
          {(
            [
              ['shield', 'Your PIN on every move', 'Payments, trades and withdrawals only go through after you enter your PIN.'],
              ['user', 'Verified accounts', 'BVN and NIN checks before withdrawals, as CBN rules require.'],
              ['bank', 'Licensed partners', 'Naira with 9PSB. Crypto processed by Breet.'],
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
          <h2>Get paid by anyone, in one link.</h2>
          <p>Payment links, hosted checkout, automatic splits and a team dashboard.</p>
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
        <h2>Your money. One conversation.</h2>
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

function PhoneChat() {
  return (
    <div className="phone">
      <div className="phone-notch" />
      <div className="phone-chat">
        <div className="bub me">Sell my $100 Apple card</div>
        <div className="bub">Rate is ₦1,500 per $. You get ₦150,000. Go ahead?</div>
        <div className="phone-quote">
          <span>You get</span>
          <b>₦150,000.00</b>
          <span className="pq-btn">Approve with PIN</span>
        </div>
        <div className="bub me">Yes, go ahead</div>
        <div className="bub ok">Done. ₦150,000 is in your balance.</div>
      </div>
      <div className="phone-input">
        Tell Knock what you want… <span>
          <Icon name="send" size={14} />
        </span>
      </div>
    </div>
  );
}

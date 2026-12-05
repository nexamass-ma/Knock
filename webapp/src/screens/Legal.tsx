// Site footer (shared by the website and the legal pages) and the legal pages.
import { ReactNode, useEffect } from 'react';
import { photos } from '../lib/photos';
import { Mark } from '../ui/kit';
import { Icon } from '../ui/Icon';

export const SUPPORT_PHONE = '+44 7575 895007';
export const SUPPORT_TEL = 'tel:+447575895007';
export const WHATSAPP = 'https://wa.me/447575895007?text=' + encodeURIComponent('Hi Knock, I need help with');

const links: [string, string][] = [
  ['How it works', 'how'],
  ['Features', 'features'],
  ['Security', 'security'],
  ['Referral', 'referral'],
  ['FAQ', 'faq'],
];

export const legalPages: [string, string][] = [
  ['/privacy', 'Privacy Policy'],
  ['/terms', 'Terms of Service'],
  ['/risk', 'Risk Disclosure'],
  ['/cookies', 'Cookie Policy'],
];

export function SiteFooter({ onJump }: { onJump?: (id: string) => void }) {
  return (
    <footer className="foot">
      <div className="foot-brand">
        <a href="/" className="foot-logo">
          <Mark size={40} />
          <b>Knock</b>
        </a>
        <p className="foot-tag">Your money moves when you do.</p>
        <a className="foot-chat" href={WHATSAPP} target="_blank" rel="noopener noreferrer">
          <WhatsAppIcon />
          <span>
            <b>Chat with support</b>
            <small>Chat us directly on WhatsApp</small>
          </span>
          <Icon name="arrowUpRight" size={18} />
        </a>
      </div>

      <div className="foot-cols">
        <nav>
          <h4>Links</h4>
          {links.map(([label, id]) =>
            onJump ? (
              <a key={id} onClick={() => onJump(id)} role="button">
                {label}
              </a>
            ) : (
              <a key={id} href={`/#${id}`}>
                {label}
              </a>
            ),
          )}
          <a href="/app">Open the app</a>
        </nav>
        <nav>
          <h4>Legal</h4>
          {legalPages.map(([href, label]) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
        </nav>
        <nav>
          <h4>Contact</h4>
          <span className="foot-small">Phone number (UK)</span>
          <a href={SUPPORT_TEL}>{SUPPORT_PHONE}</a>
          <span className="foot-small">WhatsApp</span>
          <a href={WHATSAPP} target="_blank" rel="noopener noreferrer">
            Chat with support
          </a>
        </nav>
      </div>

      <div className="foot-base">
        <p>Knock is a preview running on a sandbox. No real money moves here. Naira accounts are provided with 9PSB.</p>
        <p>
          Photos by{' '}
          {Object.values(photos).map((ph, i) => (
            <span key={ph.id}>
              {i > 0 && ', '}
              <a href={`${ph.url}?utm_source=knock&utm_medium=referral`} target="_blank" rel="noopener noreferrer">
                {ph.by}
              </a>
            </span>
          ))}{' '}
          on{' '}
          <a href="https://unsplash.com/?utm_source=knock&utm_medium=referral" target="_blank" rel="noopener noreferrer">
            Unsplash
          </a>
          .
        </p>
        <p>© {new Date().getFullYear()} Knock. Built in Nigeria.</p>
      </div>
    </footer>
  );
}

function WhatsAppIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.6 0-3.1-.4-4.4-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2c0 1.3.9 2.5 1 2.7.1.2 1.8 2.8 4.4 3.9 1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.2-.3-.2-.6-.4z"
      />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Legal pages

type Doc = { title: string; intro: string; sections: [string, ReactNode][] };

const updated = '5 December 2026';

const docs: Record<string, Doc> = {
  '/privacy': {
    title: 'Privacy Policy',
    intro: 'This policy explains what personal data Knock collects, why we use it, who we share it with and the choices you have. We follow the Nigeria Data Protection Act 2023.',
    sections: [
      ['What we collect', <ul key="a"><li>Account details: your name, email address, phone number and password (stored only in a scrambled form).</li><li>Identity details for verification: your BVN and NIN, and for Tier 3 your address and proof of address. We keep only what the law requires, and only the last 4 digits of your BVN and NIN in your profile.</li><li>Transactions: deposits, transfers, trades, bills and the references that go with them.</li><li>Device and usage data needed to keep your account secure, such as sign-in times.</li></ul>],
      ['Why we use it', <ul key="b"><li>To open and run your account and carry out the payments and trades you ask for.</li><li>To confirm who you are and meet anti-money laundering and Know Your Customer rules.</li><li>To prevent fraud and keep your account safe.</li><li>To answer you when you contact support.</li><li>To send you service messages about your account. We only send marketing if you agree, and you can stop it at any time.</li></ul>],
      ['Who we share it with', <><p>We share only what each partner needs to provide its part of the service:</p><ul><li>Our banking partner 9PSB, for your Naira account and transfers.</li><li>Our stablecoin partner, for your dollar balance.</li><li>Identity verification providers, to check your BVN, NIN and address.</li><li>Regulators and law enforcement, when the law requires it.</li></ul><p>We never sell your personal data.</p></>],
      ['How long we keep it', <p>We keep your account and transaction records for as long as your account is open and for the period the law requires after it closes, which is usually at least five years for financial records.</p>],
      ['Your rights', <p>You can ask to see the personal data we hold about you, correct it, have it deleted where the law allows, or object to how we use it. To make a request, message support on WhatsApp. You can also complain to the Nigeria Data Protection Commission.</p>],
      ['Security', <p>Every payment needs your PIN, passwords are never stored in readable form, and access to your data is limited to the people and partners who need it.</p>],
    ],
  },
  '/terms': {
    title: 'Terms of Service',
    intro: 'These terms are the agreement between you and Knock when you open an account and use our website and app. Please read them carefully.',
    sections: [
      ['Who can use Knock', <p>You must be at least 18 years old, live in Nigeria and be opening the account for yourself as an individual. Knock is not available for business accounts.</p>],
      ['Your account', <ul key="a"><li>Keep your password and PIN private. Anyone with your PIN can approve payments.</li><li>Tell us straight away if you think someone else has access to your account.</li><li>Give us true and up-to-date information, including during verification.</li></ul>],
      ['Verification and limits', <p>Your daily limits depend on your verification tier. Tier 1 needs your name, email and phone. Tier 2 adds your BVN and NIN and unlocks sending to banks. Tier 3 adds your address and proof of address. We may ask for more information at any time.</p>],
      ['Payments and trades', <ul key="b"><li>You see the amount, rate and any fee before you confirm. A confirmed payment or trade cannot usually be reversed.</li><li>Dollar rates are locked for 30 seconds. If the lock runs out, you get a new rate before anything moves.</li><li>Check recipient details carefully. We are not responsible for money sent to the wrong account because of details you entered.</li></ul>],
      ['Rewards', <p>The welcome bonus and referral rewards are bonus credit, not cash, and cannot be withdrawn. We may withhold or remove rewards gained through self-referral, fake accounts or misuse.</p>],
      ['When we may restrict your account', <p>We may pause or close your account if we suspect fraud, if the law requires it, or if you break these terms. Where we can, we will tell you why.</p>],
      ['Changes', <p>We may update these terms. If a change matters, we will tell you before it takes effect.</p>],
      ['Contact', <p>Message us on WhatsApp or call {SUPPORT_PHONE}.</p>],
    ],
  },
  '/risk': {
    title: 'Risk Disclosure',
    intro: 'Holding and trading digital dollars carries risks. Please read this before you use the Dollars features.',
    sections: [
      ['Your dollar balance', <p>Your dollar balance is held as USDT and USDC, digital dollars (stablecoins) issued by private companies and designed to keep a value of one US dollar. They are not cash in a bank and are not covered by deposit insurance.</p>],
      ['Stablecoins can lose their peg', <p>A stablecoin can trade below one US dollar, for a short time or for longer, if its issuer has problems or the market is under stress. In that case the Naira value of your balance can fall.</p>],
      ['Exchange rates change', <p>The Naira to dollar rate moves all the time. The rate you buy at can be different from the rate you later sell at, so you can get back less Naira than you put in.</p>],
      ['Networks and addresses', <p>When you receive USDT or USDC, the sender must use the network shown in the app. Coins sent on the wrong network or to the wrong address can be lost for good.</p>],
      ['Regulation', <p>Rules for digital assets in Nigeria are changing. New rules could affect which features we can offer or how they work.</p>],
      ['Only use money you can afford', <p>Do not hold more in dollars than you are comfortable with, and never share your PIN or password with anyone who offers to trade for you.</p>],
    ],
  },
  '/cookies': {
    title: 'Cookie Policy',
    intro: 'Knock keeps the number of things stored on your device to a minimum. This page explains what we store and why.',
    sections: [
      ['What we store', <ul key="a"><li>Sign-in: a secure token that keeps you logged in on this device.</li><li>Preferences: choices such as hiding your balance.</li><li>Offline files: parts of the app saved so it loads fast and works as an installed app.</li><li>Rates: the last dollar rate, so the app has something to show if you are offline.</li></ul>],
      ['What we do not use', <p>We do not use advertising cookies or sell data to advertisers. If we ever add analytics, we will update this page and ask for your consent where the law requires it.</p>],
      ['Your choices', <p>You can clear stored data in your browser settings at any time. If you do, you will be logged out and need to sign in again.</p>],
    ],
  },
};

export function LegalPage({ path }: { path: string }) {
  const doc = docs[path] ?? docs['/terms'];
  useEffect(() => {
    document.title = `${doc.title} · Knock`;
    window.scrollTo(0, 0);
  }, [doc]);
  return (
    <div className="legal-site">
      <header className="legal-top">
        <a href="/" className="foot-logo dark">
          <Mark size={30} />
          <b>Knock</b>
        </a>
        <a className="pill-cta" href="/app">
          Open app
        </a>
      </header>
      <main className="legal">
        <a className="legal-back" href="/">
          <Icon name="back" size={18} /> Home
        </a>
        <span className="eyebrow dark">Legal</span>
        <h1>{doc.title}</h1>
        <p className="legal-date">Last updated {updated}</p>
        <p className="legal-intro">{doc.intro}</p>
        <nav className="legal-tabs" aria-label="Legal pages">
          {legalPages.map(([href, label]) => (
            <a key={href} href={href} className={href === path ? 'on' : ''}>
              {label}
            </a>
          ))}
        </nav>
        {doc.sections.map(([h, body], i) => (
          <section key={h} className="legal-sec">
            <h2>
              <span>{String(i + 1).padStart(2, '0')}</span>
              {h}
            </h2>
            <div>{body}</div>
          </section>
        ))}
        <div className="legal-help">
          <b>Questions about this page?</b>
          <p>Our team is a message away.</p>
          <a className="btn-wa" href={WHATSAPP} target="_blank" rel="noopener noreferrer">
            <WhatsAppIcon /> Chat us on WhatsApp
          </a>
        </div>
      </main>
      <div className="legal-foot">
        <SiteFooter />
      </div>
    </div>
  );
}

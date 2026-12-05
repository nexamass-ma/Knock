import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { back, reset, Route, useHomeTick, useStack } from './lib/nav';
import { refreshRates } from './lib/rates';
import { haptic, useEdgeSwipeBack, usePullToRefresh } from './lib/feel';
import { logOut, mode, tick, useMe, useRecovery, useSession, User } from './lib/store';
import { ChangePassword, ChangePin, ForgotPassword, NewPassword, Recipients, Rewards, SendMoney, Statement, Tier3 } from './screens/More';
import { AddAddress, Addresses, Devices, EmergencyFreeze, Freeze, MfaGate, Passkeys, Security, SendCrypto, TwoFactor } from './screens/SecurityCenter';
import { CreatePin, InstallGate, LogIn, SignUp, Welcome } from './screens/Auth';
import { isStandalone } from './lib/install';
import { Deposit, Done, Notifications, Profile, Support, TxDetail, Verify, Withdraw } from './screens/Money';
import { History, Home, Me, Trade } from './screens/Tabs';
import { BuyByTransfer, BuyDollars, DollarsTab, Foreign, Receive, SellDollars } from './screens/Dollars';
import { Bill, BillsHub, Rates } from './screens/TradeFlows';
import { Mark, toast, ToastHost } from './ui/kit';
import { Icon } from './ui/Icon';
import { friendly } from './lib/errors';

type Tab = 'home' | 'dollars' | 'trade' | 'history' | 'me';

export function App() {
  const me = useMe();
  const session = useSession();
  const recovery = useRecovery();
  const [auth, setAuth] = useState<'welcome' | 'signup' | 'login' | 'forgot' | 'freeze'>(() => {
    const s = new URLSearchParams(window.location.search).get('start');
    return s === 'signup' || s === 'login' ? s : 'welcome';
  });

  // Anything that slips through still reaches the customer as a friendly line, never a stack trace.
  useEffect(() => {
    const onErr = (e: PromiseRejectionEvent) => {
      e.preventDefault();
      toast(friendly(e.reason));
    };
    window.addEventListener('unhandledrejection', onErr);
    return () => window.removeEventListener('unhandledrejection', onErr);
  }, []);

  // Status bar blends into the app background instead of a flat green band.
  useEffect(() => {
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', '#f5f7f4');
  }, []);

  // Settle sandbox items that finish over time (card review, crypto confirmations).
  useEffect(() => {
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);

  // Everyone installs Knock first. Exceptions: the password-reset link (it opens in the browser)
  // and the local test sandbox.
  const [installed] = useState(() => isStandalone() || mode === 'local');

  let body;
  if (!installed && !recovery) body = <InstallGate />;
  else if (session === 'loading')
    body = <HomeSkeleton />;
  else if (recovery) body = <NewPassword />;
  else if (session === 'mfa') body = <MfaGate />;
  else if (!me) {
    body =
      auth === 'signup' ? (
        <SignUp back={() => setAuth('welcome')} toLogin={() => setAuth('login')} />
      ) : auth === 'login' ? (
        <LogIn back={() => setAuth('welcome')} toSignup={() => setAuth('signup')} toForgot={() => setAuth('forgot')} toFreeze={() => setAuth('freeze')} />
      ) : auth === 'freeze' ? (
        <EmergencyFreeze back={() => setAuth('login')} />
      ) : auth === 'forgot' ? (
        <ForgotPassword back={() => setAuth('login')} />
      ) : (
        <Welcome go={setAuth} />
      );
  } else if (!me.pin) body = <CreatePin />;
  else body = <Signed me={me} onLogout={() => (reset(), setAuth('welcome'), logOut())} />;

  return (
    <div className="app">
      {body}
      <ToastHost />
    </div>
  );
}

function Signed({ me, onLogout }: { me: User; onLogout: () => void }) {
  const [tab, setTab] = useState<Tab>('home');
  const stack = useStack();
  const homeTick = useHomeTick();
  useEffect(() => setTab('home'), [homeTick]);
  const top = stack[stack.length - 1];

  // Live feedback: when a pending item settles (card approved, crypto confirmed), say so right away.
  const latest = me.notices[0];
  const seen = useRef(latest?.id);
  useEffect(() => {
    if (latest && latest.id !== seen.current && !latest.read) toast(latest.title);
    seen.current = latest?.id;
  }, [latest]);

  const pick = (t: Tab) => {
    if (t !== tab) haptic();
    if (top) reset();
    setTab(t);
    document.querySelector('.tab-scroll')?.scrollTo(0, 0);
  };
  const items: [Tab, string, string][] = [
    ['home', 'home', 'Home'],
    ['dollars', 'dollar', 'Dollars'],
    ['trade', 'trade', 'Trade'],
    ['history', 'history', 'History'],
    ['me', 'user', 'Me'],
  ];
  const nav = (cls: string) => (
    <nav className={cls} aria-label="Main">
      {cls === 'side' && (
        <a className="side-logo" href="/">
          <Mark size={28} /> <b>Knock</b>
        </a>
      )}
      {items.map(([t, icon, label]) => (
        <button key={t} className={t === tab && !top ? 'on' : ''} onClick={() => pick(t)} aria-current={t === tab ? 'page' : undefined}>
          <span>
            <Icon name={icon} size={22} />
          </span>
          {label}
        </button>
      ))}
    </nav>
  );
  // Screens slide in from the right and slide back out when you go back.
  const prev = useRef<Route[]>(stack);
  const swiped = useRef(false);
  const [leaving, setLeaving] = useState<{ route: Route; key: string } | null>(null);
  useLayoutEffect(() => {
    const p = prev.current;
    prev.current = stack;
    if (stack.length < p.length && !swiped.current) {
      const r = p[p.length - 1];
      setLeaving({ route: r, key: `${p.length - 1}-${r.name}-out` });
      const t = setTimeout(() => setLeaving(null), 280);
      return () => clearTimeout(t);
    }
    swiped.current = false;
  }, [stack]);

  const topRef = useRef<HTMLDivElement>(null);
  useEdgeSwipeBack(
    topRef,
    () => {
      swiped.current = true;
      back();
    },
    !!top,
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const { pull, busy } = usePullToRefresh(scrollRef, () => {
    tick();
    return refreshRates();
  });

  const inert = (on: boolean) => (on ? ({ inert: '' } as Record<string, string>) : {});
  return (
    <div className="signed">
      {nav('side')}
      <div className="main">
        <div className={'tabs-layer' + (top ? ' below' : '')} aria-hidden={!!top || undefined} {...inert(!!top)}>
          <div className="tab-scroll" ref={scrollRef}>
            <div className={'ptr' + (busy ? ' busy' : '')} style={{ height: pull }} aria-hidden>
              <span style={{ transform: `rotate(${pull * 4}deg)`, opacity: Math.min(1, pull / 56) }}>
                <Icon name="refresh" size={18} />
              </span>
            </div>
            <div className="tab-in" key={tab}>
              {tab === 'home' && <Home me={me} />}
              {tab === 'dollars' && <DollarsTab me={me} />}
              {tab === 'trade' && <Trade />}
              {tab === 'history' && <History me={me} />}
              {tab === 'me' && <Me me={me} onLogout={onLogout} />}
            </div>
          </div>
          {nav('bottom')}
        </div>
        {stack.map((r, i) => {
          const isTop = i === stack.length - 1;
          return (
            <Layer key={`${i}-${r.name}`} cls={isTop ? 'top' : i === stack.length - 2 ? 'below' : 'below deep'} innerRef={isTop ? topRef : undefined} inert={!isTop}>
              <StackScreen route={r} me={me} />
            </Layer>
          );
        })}
        {leaving && (
          <div key={leaving.key} className="stack-layer leaving" aria-hidden>
            <StackScreen route={leaving.route} me={me} />
          </div>
        )}
      </div>
    </div>
  );
}

/** A pushed screen. It plays the slide-in only when it first appears. */
function Layer({ cls, innerRef, inert, children }: { cls: string; innerRef?: React.Ref<HTMLDivElement>; inert: boolean; children: ReactNode }) {
  const [entering, setEntering] = useState(true);
  return (
    <div
      ref={innerRef}
      className={`stack-layer ${cls}${entering ? ' entering' : ''}`}
      onAnimationEnd={(e) => e.target === e.currentTarget && setEntering(false)}
      aria-hidden={inert || undefined}
      {...(inert ? { inert: '' } : {})}
    >
      {children}
    </div>
  );
}

function StackScreen({ route, me }: { route: Route; me: User }) {
  const p = route.params ?? {};
  switch (route.name) {
    case 'deposit':
      return <Deposit me={me} />;
    case 'withdraw':
      return <Withdraw me={me} />;
    case 'verify':
      return <Verify me={me} />;
    case 'tx':
      return <TxDetail me={me} id={p.id} />;
    case 'done':
      return <Done params={p} />;
    case 'notifications':
      return <Notifications me={me} />;
    case 'profile':
      return <Profile me={me} />;
    case 'support':
      return <Support />;
    case 'rates':
      return <Rates />;
    case 'buyDollars':
      return <BuyDollars me={me} />;
    case 'sellDollars':
      return <SellDollars me={me} />;
    case 'cashout':
      return <SellDollars me={me} cashout />;
    case 'buyTransfer':
      return <BuyByTransfer me={me} id={p.id} />;
    case 'receive':
      return <Receive me={me} />;
    case 'foreign':
      return <Foreign me={me} />;
    case 'billsHub':
      return <BillsHub />;
    case 'bill':
      return <Bill me={me} kind={p.kind as 'airtime'} preset={p} />;
    case 'security':
      return <Security me={me} />;
    case 'twoFactor':
      return <TwoFactor />;
    case 'passkeys':
      return <Passkeys />;
    case 'devices':
      return <Devices />;
    case 'addresses':
      return <Addresses me={me} />;
    case 'addAddress':
      return <AddAddress kind={p.kind} />;
    case 'freeze':
      return <Freeze me={me} />;
    case 'sendCrypto':
      return <SendCrypto me={me} />;
    case 'changePassword':
      return <ChangePassword />;
    case 'changePin':
      return <ChangePin />;
    case 'send':
      return <SendMoney me={me} initial={p} />;
    case 'recipients':
      return <Recipients me={me} />;
    case 'tier3':
      return <Tier3 me={me} />;
    case 'statement':
      return <Statement me={me} />;
    case 'rewards':
      return <Rewards me={me} />;
    case 'historyAll':
      return <HistoryScreen me={me} />;
    default:
      return null;
  }
}

function HistoryScreen({ me }: { me: User }) {
  return (
    <div className="screen">
      <header className="topbar">
        <button className="iconbtn" onClick={() => history.back()} aria-label="Back">
          <Icon name="back" />
        </button>
        <h1>Transaction history</h1>
        <div className="topbar-action" />
      </header>
      <main className="screen-body flush">
        <History me={me} />
      </main>
    </div>
  );
}

/** Shown while the account loads: the shape of Home, softly shimmering, instead of a blank splash. */
function HomeSkeleton() {
  return (
    <div className="skel" aria-busy="true" aria-label="Loading your account">
      <div className="skel-head">
        <span className="shimmer" style={{ width: 90, height: 12 }} />
        <span className="shimmer" style={{ width: 130, height: 20 }} />
      </div>
      <div className="skel-card">
        <span className="shimmer dark" style={{ width: 140, height: 30, borderRadius: 999 }} />
        <span className="shimmer dark" style={{ width: 200, height: 40, marginTop: 26 }} />
        <div className="skel-row">
          <span className="shimmer dark" style={{ flex: 1, height: 50, borderRadius: 999 }} />
          <span className="shimmer dark" style={{ flex: 1, height: 50, borderRadius: 999 }} />
        </div>
      </div>
      <div className="skel-grid">
        {Array.from({ length: 8 }, (_, i) => (
          <span key={i}>
            <span className="shimmer" style={{ width: 52, height: 52, borderRadius: 18 }} />
            <span className="shimmer" style={{ width: 44, height: 10 }} />
          </span>
        ))}
      </div>
      <div className="skel-list">
        {[0, 1, 2].map((i) => (
          <div key={i} className="skel-row">
            <span className="shimmer" style={{ width: 42, height: 42, borderRadius: 14 }} />
            <span style={{ flex: 1, display: 'grid', gap: 6 }}>
              <span className="shimmer" style={{ width: '60%', height: 12 }} />
              <span className="shimmer" style={{ width: '35%', height: 10 }} />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

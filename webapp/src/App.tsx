import { useEffect, useRef, useState } from 'react';
import { push, reset, Route, useHomeTick, useStack } from './lib/nav';
import { logOut, tick, useMe, User } from './lib/store';
import { Assistant } from './screens/Assistant';
import { CreatePin, LogIn, SignUp, Welcome } from './screens/Auth';
import { Deposit, Done, Notifications, Profile, Support, TxDetail, Verify, Withdraw } from './screens/Money';
import { History, Home, Me, Trade } from './screens/Tabs';
import { Bill, BillsHub, BuyCrypto, Rates, SellCrypto, SellGift, SendGift } from './screens/TradeFlows';
import { Mark, toast, ToastHost } from './ui/kit';
import { Icon } from './ui/Icon';

type Tab = 'home' | 'trade' | 'history' | 'me';

export function App() {
  const me = useMe();
  const [auth, setAuth] = useState<'welcome' | 'signup' | 'login'>(() => {
    const s = new URLSearchParams(window.location.search).get('start');
    return s === 'signup' || s === 'login' ? s : 'welcome';
  });

  // Settle sandbox items that finish over time (card review, crypto confirmations).
  useEffect(() => {
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);

  let body;
  if (!me) {
    body =
      auth === 'signup' ? (
        <SignUp back={() => setAuth('welcome')} toLogin={() => setAuth('login')} />
      ) : auth === 'login' ? (
        <LogIn back={() => setAuth('welcome')} toSignup={() => setAuth('signup')} />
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
    if (top) reset();
    setTab(t);
    document.querySelector('.tab-scroll')?.scrollTo(0, 0);
  };
  const items: [Tab | 'ask', string, string][] = [
    ['home', 'home', 'Home'],
    ['trade', 'trade', 'Trade'],
    ['ask', 'chat', 'Ask Knock'],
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
      {items.map(([t, icon, label]) =>
        t === 'ask' ? (
          <button key={t} className={`nav-ask${top?.name === 'assistant' ? ' on' : ''}`} onClick={() => (top?.name === 'assistant' ? undefined : push('assistant'))}>
            <span>
              <Icon name={icon} size={20} />
            </span>
            {label}
          </button>
        ) : (
          <button key={t} className={t === tab && !top ? 'on' : ''} onClick={() => pick(t)} aria-current={t === tab ? 'page' : undefined}>
            <span>
              <Icon name={icon} size={22} />
            </span>
            {label}
          </button>
        ),
      )}
    </nav>
  );
  return (
    <div className="signed">
      {nav('side')}
      <div className="main">
        <div className="tabs-layer" hidden={!!top}>
          <div className="tab-scroll">
            {tab === 'home' && <Home me={me} />}
            {tab === 'trade' && <Trade me={me} />}
            {tab === 'history' && <History me={me} />}
            {tab === 'me' && <Me me={me} onLogout={onLogout} />}
          </div>
        </div>
        {top && (
          <div className="stack-layer" key={stack.length + top.name}>
            <StackScreen route={top} me={me} />
          </div>
        )}
        {!top && nav('bottom')}
      </div>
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
    case 'assistant':
      return <Assistant me={me} />;
    case 'sellGift':
      return <SellGift initialBrand={p.brand} initialCurrency={p.currency} initialFace={p.face} />;
    case 'sendGift':
      return <SendGift me={me} initialBrand={p.brand} />;
    case 'rates':
      return <Rates />;
    case 'buyCrypto':
      return <BuyCrypto me={me} initial={p.symbol} />;
    case 'sellCrypto':
      return <SellCrypto me={me} initial={p.symbol} />;
    case 'billsHub':
      return <BillsHub />;
    case 'bill':
      return <Bill me={me} kind={p.kind as 'airtime'} preset={p} />;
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

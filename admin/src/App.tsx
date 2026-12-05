import { useCallback, useEffect, useState } from 'react';
import { ApiError, isDemo, mfaState, rpc, sb, setDemo, toApiError } from './lib/api';
import { ROLES } from './lib/format';
import { Icon } from './ui/Icon';
import { Avatar, Sheet, Skeleton, ToastHost } from './ui/kit';
import { Login, MfaChallenge, MfaEnroll, NotStaff } from './screens/Auth';
import { Overview } from './screens/Overview';
import { Customer, Customers } from './screens/Customers';
import { Transactions, Withdrawals } from './screens/Money';
import { Adjustments, Holds, Security } from './screens/Risk';
import { Audit, Providers, Rewards, Settings, StaffPage } from './screens/Control';

export interface Me {
  staff: { id: string; email: string; name: string; role: string } | null;
  aal?: string;
  perms?: string[];
  email?: string;
}
export const can = (me: Me, p: string) => !!me.perms?.includes(p);

// [route, label, icon, permission, group]
const NAV: [string, string, string, string, string][] = [
  ['', 'Overview', 'grid', 'view', 'Operations'],
  ['customers', 'Customers', 'users', 'view', 'Operations'],
  ['transactions', 'Transactions', 'receipt', 'view', 'Money'],
  ['withdrawals', 'Withdrawals', 'arrowUpRight', 'view', 'Money'],
  ['adjustments', 'Adjustments', 'scale', 'view', 'Money'],
  ['holds', 'Holds review', 'hand', 'view', 'Risk'],
  ['security', 'Security activity', 'shield', 'view', 'Risk'],
  ['rewards', 'Referrals & rewards', 'gift', 'view', 'Growth'],
  ['settings', 'Rates, fees & limits', 'sliders', 'view', 'Control'],
  ['providers', 'Providers', 'plug', 'view', 'Control'],
  ['audit', 'Audit log', 'list', 'audit', 'Control'],
  ['staff', 'Staff & roles', 'key', 'view', 'Control'],
];
const TABS = ['', 'customers', 'holds', 'transactions'];
const IDLE_MS = 15 * 60 * 1000;

const parseHash = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);

function useHash() {
  const [parts, setParts] = useState(parseHash);
  useEffect(() => {
    const f = () => {
      setParts(parseHash());
      document.querySelector('.main')?.scrollTo({ top: 0 });
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return parts;
}

type Phase = 'loading' | 'login' | 'not_staff' | 'enroll' | 'challenge' | 'ready';

export function App() {
  const [phase, setPhase] = useState<Phase>('loading');
  const [me, setMe] = useState<Me | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);

  const check = useCallback(async () => {
    setErr(null);
    try {
      if (isDemo()) {
        setMe(await rpc<Me>('admin_me'));
        setPhase('ready');
        return;
      }
      const { data } = await sb.auth.getSession();
      if (!data.session) return setPhase('login');
      const m = await rpc<Me>('admin_me');
      setMe(m);
      if (!m.staff) return setPhase('not_staff');
      const s = await mfaState();
      setFactorId(s.factorId);
      if (!s.factorId) return setPhase('enroll');
      if (s.aal !== 'aal2') return setPhase('challenge');
      setPhase('ready');
    } catch (e) {
      setErr(toApiError(e));
      setPhase('login');
    }
  }, []);

  useEffect(() => {
    check();
  }, [check]);

  const signOut = useCallback(async () => {
    if (isDemo()) setDemo(false);
    else await sb.auth.signOut();
    setMe(null);
    location.hash = '';
    setPhase('login');
  }, []);

  // Sign out after 15 minutes without activity.
  useEffect(() => {
    if (phase !== 'ready') return;
    let t = setTimeout(signOut, IDLE_MS);
    const bump = () => {
      clearTimeout(t);
      t = setTimeout(signOut, IDLE_MS);
    };
    const ev = ['pointerdown', 'keydown', 'scroll', 'touchstart'];
    ev.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    return () => {
      clearTimeout(t);
      ev.forEach((e) => window.removeEventListener(e, bump));
    };
  }, [phase, signOut]);

  let body;
  if (phase === 'loading') body = <div className="boot"><img src="/knock_mark.svg" alt="" width={56} height={56} /></div>;
  else if (phase === 'login') body = <Login error={err} onDone={check} onDemo={() => (setDemo(true), check())} />;
  else if (phase === 'not_staff') body = <NotStaff email={me?.email} onSignOut={signOut} />;
  else if (phase === 'enroll') body = <MfaEnroll onDone={check} onSignOut={signOut} />;
  else if (phase === 'challenge') body = <MfaChallenge factorId={factorId!} onDone={check} onSignOut={signOut} />;
  else body = <Shell me={me!} onSignOut={signOut} />;
  return <ToastHost>{body}</ToastHost>;
}

function Shell({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const parts = useHash();
  const page = parts[0] ?? '';
  const [more, setMore] = useState(false);
  const [badges, setBadges] = useState<{ holds?: number; adjustments?: number }>({});
  const nav = NAV.filter((n) => can(me, n[3]));
  const groups = [...new Set(nav.map((n) => n[4]))];
  const entry = NAV.find((n) => n[0] === page);

  useEffect(() => {
    rpc<any>('admin_overview')
      .then((o) => setBadges({ holds: o.open_holds, adjustments: o.pending_adjustments }))
      .catch(() => {});
  }, [page]);

  const badge = (k: string) => (k === 'holds' ? badges.holds : k === 'adjustments' ? badges.adjustments : 0);
  const link = (k: string, l: string, icon: string, onClick?: () => void) => (
    <a key={k} href={'#/' + k} className={page === k ? 'on' : ''} onClick={onClick}>
      <Icon name={icon} size={20} />
      <span className="grow">{l}</span>
      {!!badge(k) && <span className="nav-badge">{badge(k)}</span>}
    </a>
  );

  return (
    <div className="shell">
      <aside className="side">
        <a className="brand" href="#/">
          <img src="/knock_mark.svg" alt="" width={34} height={34} />
          <div>
            Knock Admin
            <small>{isDemo() ? 'Sample data' : 'Operations'}</small>
          </div>
        </a>
        <nav className="nav">
          {groups.map((g) => (
            <div key={g}>
              <div className="nav-group">{g}</div>
              {nav.filter((n) => n[4] === g).map(([k, l, i]) => link(k, l, i))}
            </div>
          ))}
        </nav>
        <div className="side-me">
          <Avatar name={me.staff!.name || me.staff!.email} size={34} />
          <div className="grow">
            <b>{me.staff!.name || me.staff!.email}</b>
            <small>{me.staff!.role}</small>
          </div>
          <button className="icon-btn" onClick={onSignOut} aria-label="Sign out" title="Sign out">
            <Icon name="logout" size={19} />
          </button>
        </div>
      </aside>

      <div className="main">
        {isDemo() && (
          <div className="demo-bar">
            <Icon name="sparkle" size={16} />
            Sample data in this tab only. Nothing here touches real customers.
            <button onClick={onSignOut}>Exit</button>
          </div>
        )}
        <header className="topbar">
          <img src="/knock_mark.svg" alt="" width={30} height={30} />
          <b className="grow">{entry?.[1] ?? 'Knock Admin'}</b>
          <button className="icon-btn" onClick={() => setMore(true)} aria-label="Menu">
            <Avatar name={me.staff!.name || me.staff!.email} size={32} />
          </button>
        </header>
        <div className="content">
          <Page parts={parts} me={me} />
        </div>
      </div>

      <nav className="tabbar">
        {TABS.map((k) => {
          const n = NAV.find((x) => x[0] === k)!;
          return (
            <a key={k} href={'#/' + k} className={page === k ? 'on' : ''}>
              <span className="tab-icon">
                <Icon name={n[2]} size={22} />
                {!!badge(k) && <i className="dot">{badge(k)}</i>}
              </span>
              {k === '' ? 'Home' : k === 'transactions' ? 'Money' : n[1].split(' ')[0]}
            </a>
          );
        })}
        <button className={!TABS.includes(page) ? 'on' : ''} onClick={() => setMore(true)}>
          <span className="tab-icon">
            <Icon name="menu" size={22} />
            {!!badges.adjustments && <i className="dot">{badges.adjustments}</i>}
          </span>
          More
        </button>
      </nav>

      {more && (
        <Sheet title="Knock Admin" onClose={() => setMore(false)}>
          <div className="me-card">
            <Avatar name={me.staff!.name || me.staff!.email} size={44} />
            <div className="grow">
              <b>{me.staff!.name || me.staff!.email}</b>
              <small className="muted">{me.staff!.email}</small>
              <small className="muted">{ROLES[me.staff!.role]}</small>
            </div>
          </div>
          <nav className="nav sheet-nav">{nav.map(([k, l, i]) => link(k, l, i, () => setMore(false)))}</nav>
          <button className="btn ghost" onClick={onSignOut}>
            <Icon name="logout" size={18} /> Sign out
          </button>
        </Sheet>
      )}
    </div>
  );
}

function Page({ parts, me }: { parts: string[]; me: Me }) {
  const [page, id] = parts;
  switch (page ?? '') {
    case '':
      return <Overview />;
    case 'customers':
      return id ? <Customer id={id} me={me} /> : <Customers />;
    case 'transactions':
      return <Transactions />;
    case 'withdrawals':
      return <Withdrawals me={me} />;
    case 'adjustments':
      return <Adjustments me={me} />;
    case 'holds':
      return <Holds me={me} />;
    case 'security':
      return <Security />;
    case 'rewards':
      return <Rewards />;
    case 'settings':
      return <Settings me={me} />;
    case 'providers':
      return <Providers />;
    case 'audit':
      return <Audit />;
    case 'staff':
      return <StaffPage me={me} />;
    default:
      return <Skeleton />;
  }
}

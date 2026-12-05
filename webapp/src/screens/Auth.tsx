import { FormEvent, useEffect, useState } from 'react';
import { logIn, setPin, signUp } from '../lib/store';
import { Button, Field, Keypad, Mark, PinDots } from '../ui/kit';
import { Icon } from '../ui/Icon';

const scenes = [
  { a: 'Your money.', b: 'One conversation.', body: 'Tell Knock what you want. It prices it, you approve, it moves.', art: 'chat' },
  { a: 'Sell crypto & gift cards', b: 'for Naira, fast.', body: 'Live rates, locked before you confirm. Paid to your balance in minutes.', art: 'coins' },
  { a: 'Airtime, data, bills.', b: 'Sorted.', body: 'Power, cable, airtime and data in a couple of taps.', art: 'bills' },
  { a: 'A dollar card', b: 'for every checkout.', body: 'A virtual USD card for shopping and subscriptions. Coming soon.', art: 'card' },
];

function Art({ kind }: { kind: string }) {
  if (kind === 'chat')
    return (
      <div className="art art-chat">
        <div className="bub me">Sell my $100 gift card</div>
        <div className="bub">Rate is ₦1,180 per $. You get ₦118,000. Go ahead?</div>
        <div className="bub me">Yes, go 👍</div>
        <div className="bub ok">Done ✓ ₦118,000 is in your balance.</div>
      </div>
    );
  if (kind === 'coins')
    return (
      <div className="art art-coins">
        <span className="naira">₦</span>
        {['₿', 'Ξ', '₮', '$', '◎'].map((g, i) => (
          <span key={g} className="coin" style={{ ['--i' as string]: i }}>
            {g}
          </span>
        ))}
      </div>
    );
  if (kind === 'bills')
    return (
      <div className="art art-bills">
        {[
          ['bolt', 'Power'],
          ['wifi', 'Data'],
          ['phone', 'Airtime'],
          ['tv', 'Cable'],
        ].map(([i, l], k) => (
          <div key={l} className="tile" style={{ ['--i' as string]: k }}>
            <Icon name={i} size={26} />
            <span>{l}</span>
          </div>
        ))}
      </div>
    );
  return (
    <div className="art art-card">
      <div className="vcard">
        <Mark size={30} white />
        <span className="vnum">•••• 4821</span>
        <span className="vusd">USD</span>
      </div>
    </div>
  );
}

export function Welcome({ go }: { go: (s: 'signup' | 'login') => void }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % scenes.length), 3800);
    return () => clearInterval(t);
  }, []);
  const s = scenes[i];
  return (
    <div className="welcome">
      <div className="welcome-brand">
        <Mark size={34} />
        <b>KNOCK</b>
      </div>
      <div className="welcome-stage" key={i}>
        <Art kind={s.art} />
        <h1>
          {s.a}
          <br />
          <em>{s.b}</em>
        </h1>
        <p>{s.body}</p>
      </div>
      <div className="dots">
        {scenes.map((_, k) => (
          <span key={k} className={k === i ? 'on' : ''} onClick={() => setI(k)} />
        ))}
      </div>
      <div className="welcome-actions">
        <Button onClick={() => go('signup')}>Create Account</Button>
        <Button kind="secondary" onClick={() => go('login')}>
          Log In
        </Button>
        <small>Prototype running on a sandbox. No real money moves.</small>
      </div>
    </div>
  );
}

export function SignUp({ back, toLogin }: { back: () => void; toLogin: () => void }) {
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await signUp(f);
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="auth" onSubmit={submit}>
      <button type="button" className="iconbtn" onClick={back} aria-label="Back">
        <Icon name="back" />
      </button>
      <h1>Create your account</h1>
      <p className="muted">It takes a minute. You get a Naira account number straight away.</p>
      <Field label="Full name">
        <input value={f.name} onChange={set('name')} autoComplete="name" placeholder="As on your BVN" />
      </Field>
      <Field label="Email">
        <input value={f.email} onChange={set('email')} type="email" autoComplete="email" placeholder="you@example.com" />
      </Field>
      <Field label="Phone number">
        <div className="prefix">
          <span>🇳🇬 +234</span>
          <input value={f.phone} onChange={set('phone')} inputMode="tel" autoComplete="tel-national" placeholder="0803 123 4567" />
        </div>
      </Field>
      <Field label="Password" hint="At least 8 characters">
        <input value={f.password} onChange={set('password')} type="password" autoComplete="new-password" />
      </Field>
      {err && <p className="form-err">{err}</p>}
      <div className="grow" />
      <Button type="submit" disabled={busy}>
        {busy ? 'Creating…' : 'Continue'}
      </Button>
      <p className="center muted">
        Have an account?{' '}
        <a onClick={toLogin} role="button">
          Log in
        </a>
      </p>
    </form>
  );
}

export function LogIn({ back, toSignup }: { back: () => void; toSignup: () => void }) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      await logIn(email, pw);
    } catch (x) {
      setErr((x as Error).message);
    }
  };
  return (
    <form className="auth" onSubmit={submit}>
      <button type="button" className="iconbtn" onClick={back} aria-label="Back">
        <Icon name="back" />
      </button>
      <h1>Welcome back</h1>
      <p className="muted">Log in to your Knock account.</p>
      <Field label="Email">
        <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" />
      </Field>
      <Field label="Password">
        <input value={pw} onChange={(e) => setPw(e.target.value)} type="password" autoComplete="current-password" />
      </Field>
      {err && <p className="form-err">{err}</p>}
      <div className="grow" />
      <Button type="submit">Log In</Button>
      <p className="center muted">
        New to Knock?{' '}
        <a onClick={toSignup} role="button">
          Create an account
        </a>
      </p>
      <p className="center tiny">Sandbox accounts live only in this browser.</p>
    </form>
  );
}

export function CreatePin() {
  const [first, setFirst] = useState('');
  const [pin, setP] = useState('');
  const [err, setErr] = useState('');
  const press = (d: string) => {
    setErr('');
    if (d === '<') return setP((p) => p.slice(0, -1));
    const next = (pin + d).slice(0, 4);
    setP(next);
    if (next.length < 4) return;
    setTimeout(() => {
      if (!first) {
        setFirst(next);
        setP('');
      } else if (first === next) setPin(next);
      else {
        setErr("PINs didn't match. Start again.");
        setFirst('');
        setP('');
      }
    }, 150);
  };
  return (
    <div className="auth pin-screen">
      <Mark size={44} />
      <h1>{first ? 'Confirm your PIN' : 'Create a transaction PIN'}</h1>
      <p className="muted">You'll use this 4-digit PIN to approve every payment, trade and withdrawal.</p>
      <PinDots value={pin} error={!!err} />
      <p className="pin-err">{err || ' '}</p>
      <Keypad onPress={press} />
    </div>
  );
}

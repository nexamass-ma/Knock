import { FormEvent, useState } from 'react';
import { bg, photos } from '../lib/photos';
import { logIn, mode, setPin, signUp } from '../lib/store';
import { Button, Field, Keypad, Mark, PinDots } from '../ui/kit';
import { Icon } from '../ui/Icon';

export function Welcome({ go }: { go: (s: 'signup' | 'login') => void }) {
  return (
    <div className="welcome-wrap">
      <div className="frame welcome" style={bg(photos.hero.id)}>
        <a className="welcome-brand" href="/">
          <Mark size={30} />
          <b>Knock</b>
        </a>
        <div className="welcome-stage">
          <h1>
            Money moves.
            <br />
            Make yours count.
          </h1>
          <p>Save in dollars, buy and sell at a locked rate, get paid from abroad, sell gift cards and pay bills. Your PIN approves every move.</p>
        </div>
        <div className="welcome-actions">
          <button className="btn-white" onClick={() => go('signup')}>
            Create account
          </button>
          <button className="btn-glass" onClick={() => go('login')}>
            Log in
          </button>
          <small>Preview on a sandbox. No real money moves.</small>
        </div>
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
          <span>+234</span>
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
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErr('');
    setBusy(true);
    try {
      await logIn(email, pw);
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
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
      <Button type="submit" disabled={busy}>
        {busy ? 'Logging in…' : 'Log In'}
      </Button>
      <p className="center muted">
        New to Knock?{' '}
        <a onClick={toSignup} role="button">
          Create an account
        </a>
      </p>
      <p className="center tiny">{mode === 'cloud' ? 'Your account works on any device. Money movement is still sandbox.' : 'Sandbox accounts live only in this browser.'}</p>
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
      } else if (first === next) setPin(next).catch((e) => setErr((e as Error).message));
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

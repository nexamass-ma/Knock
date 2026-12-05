import { FormEvent, useEffect, useState } from 'react';
import { friendly } from '../lib/errors';
import { canPrompt, markOffered, platform, promptInstall, shouldOfferInstall } from '../lib/install';
import { bg, photos } from '../lib/photos';
import { logIn, logInWithPasskey, mode, setPin, signUp } from '../lib/store';
import { passkeysEnabled } from '../lib/security';
import { Button, Field, Keypad, Mark, PinDots, Sheet, toast } from '../ui/kit';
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
          <p>Save in dollars, buy and sell at a locked rate, get paid from abroad and pay bills. Your PIN approves every move.</p>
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
      setErr(friendly(x));
    } finally {
      setBusy(false);
    }
  };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const [offer, setOffer] = useState(false);
  useEffect(() => {
    if (!shouldOfferInstall()) return;
    markOffered();
    const t = setTimeout(() => setOffer(true), 350);
    return () => clearTimeout(t);
  }, []);
  return (
    <form className="auth" onSubmit={submit}>
      <InstallSheet open={offer} onClose={() => setOffer(false)} />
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

/** Pop-up shown when someone taps Create account: put Knock on the home screen like an app. */
export function InstallSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const os = platform();
  const [native, setNative] = useState(canPrompt());
  useEffect(() => {
    if (!open) return;
    setNative(canPrompt());
    const t = setInterval(() => setNative(canPrompt()), 500);
    return () => clearInterval(t);
  }, [open]);
  const install = async () => {
    const ok = await promptInstall();
    onClose();
    if (ok) toast('Knock is on your home screen');
  };
  return (
    <Sheet open={open} onClose={onClose}>
      <div className="install">
        <img src="/icons/Icon-192.png" width={64} height={64} alt="" />
        <h2>Install Knock on your phone</h2>
        <p>Open Knock from your home screen like any app. It loads faster, opens full screen and keeps you signed in.</p>
        {native ? (
          <Button onClick={install}>Install Knock</Button>
        ) : os === 'ios' ? (
          <ol className="install-steps">
            <li>
              Tap <b>Share</b> <Icon name="share" size={16} /> in Safari's toolbar
            </li>
            <li>
              Choose <b>Add to Home Screen</b>
            </li>
            <li>
              Tap <b>Add</b>
            </li>
          </ol>
        ) : (
          <ol className="install-steps">
            <li>
              Open your browser menu <b>⋮</b>
            </li>
            <li>
              Tap <b>Install app</b> or <b>Add to Home screen</b>
            </li>
          </ol>
        )}
        <Button kind="ghost" onClick={onClose}>
          {native ? 'Not now' : 'Continue in browser'}
        </Button>
      </div>
    </Sheet>
  );
}

export function LogIn({ back, toSignup, toForgot, toFreeze }: { back: () => void; toSignup: () => void; toForgot: () => void; toFreeze: () => void }) {
  const [pk, setPk] = useState(false);
  useEffect(() => {
    void passkeysEnabled().then(setPk);
  }, []);
  const withPasskey = async () => {
    setErr('');
    setBusy(true);
    try {
      await logInWithPasskey();
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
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
      setErr(friendly(x));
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
      <a className="forgot" onClick={toForgot} role="button">
        Forgot password?
      </a>
      {err && <p className="form-err">{err}</p>}
      <Button type="submit" disabled={busy}>
        {busy ? 'Logging in…' : 'Log In'}
      </Button>
      {pk && (
        <Button kind="secondary" onClick={withPasskey} disabled={busy}>
          <span className="alt-login">
            <Icon name="fingerprint" size={18} /> Log in with Face ID or fingerprint
          </span>
        </Button>
      )}
      <p className="center muted">
        New to Knock?{' '}
        <a onClick={toSignup} role="button">
          Create an account
        </a>
      </p>
      {mode === 'cloud' && (
        <p className="center tiny">
          Lost your phone?{' '}
          <a onClick={toFreeze} role="button">
            Freeze your account
          </a>
        </p>
      )}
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
      } else if (first === next) setPin(next).catch((e) => setErr(friendly(e)));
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

/** The app only runs once Knock is installed: in a browser tab, /app shows how to install it. */
export function InstallGate() {
  const os = platform();
  const [native, setNative] = useState(canPrompt());
  const [done, setDone] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNative(canPrompt()), 500);
    const onInstalled = () => setDone(true);
    window.addEventListener('appinstalled', onInstalled);
    return () => (clearInterval(t), window.removeEventListener('appinstalled', onInstalled));
  }, []);
  const install = async () => {
    if (await promptInstall()) setDone(true);
  };
  return (
    <div className="gate">
      <div className="gate-card install">
        <img src="/icons/Icon-192.png" width={72} height={72} alt="" />
        {done ? (
          <>
            <h2>Knock is installed</h2>
            <p>Open Knock from your home screen to create your account or log in.</p>
          </>
        ) : (
          <>
            <h2>Install Knock to continue</h2>
            <p>Knock opens from your home screen like any app, full screen and signed in. It doesn't run in a browser tab.</p>
            {native ? (
              <Button onClick={install}>Install Knock</Button>
            ) : os === 'ios' ? (
              <ol className="install-steps">
                <li>
                  Open this page in <b>Safari</b>
                </li>
                <li>
                  Tap <b>Share</b> <Icon name="share" size={16} /> in the toolbar
                </li>
                <li>
                  Choose <b>Add to Home Screen</b>, then tap <b>Add</b>
                </li>
                <li>Open Knock from your home screen</li>
              </ol>
            ) : os === 'android' ? (
              <ol className="install-steps">
                <li>
                  Open this page in <b>Chrome</b>
                </li>
                <li>
                  Tap the menu <b>⋮</b>, then <b>Install app</b> or <b>Add to Home screen</b>
                </li>
                <li>Open Knock from your home screen</li>
              </ol>
            ) : (
              <ol className="install-steps">
                <li>
                  On your phone, go to <b>{location.host}/app</b>
                </li>
                <li>Add Knock to your home screen and open it from there</li>
                <li>On a computer, use Chrome or Edge and click the install icon in the address bar</li>
              </ol>
            )}
          </>
        )}
        <a className="gate-back" href="/">
          Back to the website
        </a>
      </div>
    </div>
  );
}

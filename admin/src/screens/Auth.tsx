import { ReactNode, useEffect, useState } from 'react';
import qrcode from 'qrcode-generator';
import { ApiError, mfaEnroll, mfaVerify, sb, toApiError } from '../lib/api';
import { Icon } from '../ui/Icon';
import { ErrorBox, Field } from '../ui/kit';

function AuthFrame({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  return (
    <div className="auth">
      <div className="auth-art">
        <img src="/knock_mark.svg" alt="" width={56} height={56} />
        <h2>Knock Admin</h2>
        <p>Staff only. Every action is recorded with your name.</p>
        <ul>
          <li><Icon name="shield" size={18} /> 2-step sign-in for every staff member</li>
          <li><Icon name="list" size={18} /> Audit log of every change</li>
          <li><Icon name="scale" size={18} /> Two people for every balance change</li>
        </ul>
      </div>
      <div className="auth-card">
        <img className="auth-logo" src="/knock_mark.svg" alt="" width={44} height={44} />
        <h1>{title}</h1>
        {sub && <p className="muted">{sub}</p>}
        <div className="stack">{children}</div>
      </div>
    </div>
  );
}

export function Login({ error, onDone, onDemo }: { error: ApiError | null; onDone: () => void; onDemo: () => void }) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(error);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const { error: er } = await sb.auth.signInWithPassword({ email: email.trim(), password: pw });
    setBusy(false);
    if (er) return setErr(new ApiError('login', /invalid/i.test(er.message) ? 'Email or password is wrong.' : er.message));
    onDone();
  };
  return (
    <AuthFrame title="Staff sign in" sub="Use your Knock staff email and password.">
      <form className="stack" onSubmit={go}>
        <Field label="Email">
          <input className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label="Password">
          <input className="input" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required />
        </Field>
        {err && <ErrorBox error={err} />}
        <button className="btn primary" disabled={busy || !email || !pw}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <div className="or">or</div>
      <button className="btn ghost" onClick={onDemo}>
        <Icon name="sparkle" size={18} /> Preview with sample data
      </button>
    </AuthFrame>
  );
}

export function NotStaff({ email, onSignOut }: { email?: string; onSignOut: () => void }) {
  return (
    <AuthFrame title="Not a staff account" sub={<>{email ?? 'This account'} is not on the Knock staff list. Ask an owner to invite this email in Staff & roles, then sign in again.</>}>
      <button className="btn primary" onClick={onSignOut}>
        Sign in with another account
      </button>
    </AuthFrame>
  );
}

export function MfaEnroll({ onDone, onSignOut }: { onDone: () => void; onSignOut: () => void }) {
  const [f, setF] = useState<{ factorId: string; uri: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    mfaEnroll().then(setF, (e) => setErr(toApiError(e)));
  }, []);
  const qr = (() => {
    if (!f) return '';
    const q = qrcode(0, 'M');
    q.addData(f.uri);
    q.make();
    return q.createDataURL(5, 2);
  })();
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      await mfaVerify(f!.factorId, code);
      onDone();
    } catch (e) {
      setErr(toApiError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthFrame title="Turn on 2-step sign-in" sub="Staff must use an authenticator app (Google Authenticator, 1Password, Authy). Scan the code, then enter the 6 digits.">
      {f ? (
        <>
          <img className="qr" src={qr} alt="QR code for your authenticator app" width={180} height={180} />
          <details className="secret">
            <summary>Can't scan? Enter this key</summary>
            <code>{f.secret}</code>
          </details>
          <Field label="6-digit code">
            <input className="input code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
          </Field>
        </>
      ) : !err ? (
        <div className="muted">Preparing…</div>
      ) : null}
      {err && <ErrorBox error={err} />}
      <button className="btn primary" disabled={!f || code.length !== 6 || busy} onClick={go}>
        {busy ? 'Checking…' : 'Turn on and continue'}
      </button>
      <button className="btn ghost" onClick={onSignOut}>
        Sign out
      </button>
    </AuthFrame>
  );
}

export function MfaChallenge({ factorId, onDone, onSignOut }: { factorId: string; onDone: () => void; onSignOut: () => void }) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await mfaVerify(factorId, code);
      onDone();
    } catch (er) {
      setErr(toApiError(er));
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthFrame title="Enter your code" sub="Open your authenticator app and type the 6-digit Knock code.">
      <form className="stack" onSubmit={go}>
        <input className="input code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus aria-label="6-digit code" />
        {err && <ErrorBox error={err} />}
        <button className="btn primary" disabled={code.length !== 6 || busy}>
          {busy ? 'Checking…' : 'Continue'}
        </button>
      </form>
      <button className="btn ghost" onClick={onSignOut}>
        Sign out
      </button>
    </AuthFrame>
  );
}

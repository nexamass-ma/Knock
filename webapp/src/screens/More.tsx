import { friendly } from '../lib/errors';
// Account security, sending money, and rewards.
import { FormEvent, useEffect, useState } from 'react';
import { banks, bankName, tierRules } from '../lib/catalog';
import { haptic } from '../lib/feel';
import { back, push } from '../lib/nav';
import {
  Beneficiary,
  changePassword,
  changePin,
  findKnockUser,
  inviteLink,
  myReferrals,
  naira,
  nigerianStates,
  statementCsv,
  statementRows,
  submitTier3,
  Tx,
  Referral,
  referralCode,
  removeBeneficiary,
  requestPasswordReset,
  resolveAccountName,
  sendToBank,
  sendToKnock,
  setNewPassword,
  spentToday,
  tradeVolumeUsd,
  usd,
  useRewards,
  User,
} from '../lib/store';
import { Avatar, Banner, Button, Chips, copy, Empty, Field, fmtInput, Keypad, Mark, parseAmount, PinDots, ReviewSheet, Screen, toast } from '../ui/kit';
import { assessWithdrawal } from '../lib/security';
import { holdNote, useWithdrawalCheck } from './SecurityCenter';
import { Icon } from '../ui/Icon';
import { done } from './Money';

// ---------------------------------------------------------------------------
// Forgot password (signed out) and the new-password screen after the email link

export function ForgotPassword({ back: goBack }: { back: () => void }) {
  const [email, setEmail] = useState('');
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await requestPasswordReset(email);
      setSent(true);
    } catch (x) {
      setErr(friendly(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="auth" onSubmit={submit}>
      <button type="button" className="iconbtn" onClick={goBack} aria-label="Back">
        <Icon name="back" />
      </button>
      <h1>Reset your password</h1>
      {sent ? (
        <>
          <p className="muted">
            If <b>{email.trim()}</b> has a Knock account, a reset link is on its way. Open it on this phone to choose a new password. Check spam if it is not there in a few minutes.
          </p>
          <Button onClick={goBack}>Back to log in</Button>
        </>
      ) : (
        <>
          <p className="muted">Enter the email you signed up with and we'll send you a link to choose a new password.</p>
          <Field label="Email">
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" placeholder="you@example.com" />
          </Field>
          {err && <p className="form-err">{err}</p>}
          <Button type="submit" disabled={busy}>
            {busy ? 'Sending…' : 'Send reset link'}
          </Button>
        </>
      )}
    </form>
  );
}

export function NewPassword() {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    if (pw !== pw2) return setErr("The passwords don't match.");
    setBusy(true);
    try {
      await setNewPassword(pw);
      toast('Password changed');
      history.replaceState(null, '', '/app');
    } catch (x) {
      setErr(friendly(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="auth" onSubmit={submit}>
      <Mark size={40} />
      <h1>Choose a new password</h1>
      <p className="muted">Use at least 8 characters. You'll use it to log in on any device.</p>
      <Field label="New password">
        <input value={pw} onChange={(e) => setPw(e.target.value)} type="password" autoComplete="new-password" />
      </Field>
      <Field label="Type it again">
        <input value={pw2} onChange={(e) => setPw2(e.target.value)} type="password" autoComplete="new-password" />
      </Field>
      {err && <p className="form-err">{err}</p>}
      <Button type="submit" disabled={busy}>
        {busy ? 'Saving…' : 'Save password'}
      </Button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Security: change password and PIN

export function ChangePassword() {
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setErr('');
    setBusy(true);
    try {
      await changePassword(cur, pw);
      toast('Password changed');
      back();
    } catch (x) {
      setErr(friendly(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen
      title="Change password"
      footer={
        <Button onClick={submit} disabled={busy || !cur || pw.length < 8}>
          {busy ? 'Saving…' : 'Save new password'}
        </Button>
      }
    >
      <Field label="Current password">
        <input value={cur} onChange={(e) => setCur(e.target.value)} type="password" autoComplete="current-password" />
      </Field>
      <Field label="New password" hint="At least 8 characters">
        <input value={pw} onChange={(e) => setPw(e.target.value)} type="password" autoComplete="new-password" />
      </Field>
      {err && <p className="form-err">{err}</p>}
    </Screen>
  );
}

export function ChangePin() {
  const steps = ['Enter your current PIN', 'Enter a new PIN', 'Confirm your new PIN'];
  const [step, setStep] = useState(0);
  const [vals, setVals] = useState<string[]>([]);
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const press = (d: string) => {
    setErr('');
    if (d === '<') return setPin((p) => p.slice(0, -1));
    const next = (pin + d).slice(0, 4);
    setPin(next);
    if (next.length < 4) return;
    setTimeout(async () => {
      const all = [...vals, next];
      setPin('');
      if (step < 2) {
        setVals(all);
        setStep(step + 1);
        return;
      }
      if (all[1] !== all[2]) {
        haptic('error');
        setErr("The new PINs didn't match. Try again.");
        setVals([all[0]]);
        setStep(1);
        return;
      }
      try {
        await changePin(all[0], all[1]);
        haptic('success');
        toast('PIN changed');
        back();
      } catch (x) {
        haptic('error');
        setErr(friendly(x));
        setVals([]);
        setStep(0);
      }
    }, 150);
  };
  return (
    <Screen title="Change PIN">
      <div className="pin-change">
        <h2>{steps[step]}</h2>
        <PinDots value={pin} error={!!err} />
        <p className="pin-err">{err || ' '}</p>
        <Keypad onPress={press} />
      </div>
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// Send money

export function SendMoney({ me, initial }: { me: User; initial?: { kind?: string; account?: string; bank?: string; name?: string } }) {
  const [to, setTo] = useState<'Knock user' | 'Bank account'>(initial?.kind === 'bank' ? 'Bank account' : 'Knock user');
  const [q, setQ] = useState(initial?.kind === 'knock' ? initial.account ?? '' : '');
  const [found, setFound] = useState<{ name: string; account: string } | null>(initial?.kind === 'knock' && initial.name && initial.account ? { name: initial.name, account: initial.account } : null);
  const [looking, setLooking] = useState(false);
  const [bank, setBank] = useState(initial?.bank ?? '058');
  const [acct, setAcct] = useState(initial?.kind === 'bank' ? initial.account ?? '' : '');
  const [amt, setAmt] = useState('');
  const [note, setNote] = useState('');
  const [keep, setKeep] = useState(true);
  const [err, setErr] = useState('');
  const [pin, setPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const amount = parseAmount(amt);
  const isBank = to === 'Bank account';
  const bankNameResolved = isBank ? resolveAccountName(bank, acct) : '';
  const rule = tierRules[me.tier];
  const left = Math.max(0, (rule?.daily ?? 0) - spentToday(me));
  const saved = (me.beneficiaries ?? []).filter((b) => b.kind === (isBank ? 'bank' : 'knock'));

  // Look the Knock user up as soon as a full phone or account number is typed.
  useEffect(() => {
    if (isBank) return;
    const clean = q.replace(/\s/g, '');
    if (found && (found.account === clean || clean.length < 10)) return;
    setFound(null);
    if (clean.length < 10) return;
    let live = true;
    setLooking(true);
    const t = setTimeout(async () => {
      try {
        const r = await findKnockUser(clean);
        if (live) setFound(r);
        if (live && !r) setErr('No Knock account has that phone or account number.');
      } catch (x) {
        if (live) setErr(friendly(x));
      } finally {
        if (live) setLooking(false);
      }
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, isBank]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (b: Beneficiary) => {
    setErr('');
    if (b.kind === 'knock') {
      setQ(b.account);
      setFound({ name: b.name, account: b.account });
    } else {
      setBank(b.bank ?? '058');
      setAcct(b.account);
    }
  };

  const { assessment, checking, run, reset: resetCheck } = useWithdrawalCheck();
  const next = async () => {
    setErr('');
    resetCheck();
    if (me.frozenAt) return setErr('Your account is frozen. Unfreeze it in Me > Security to send money.');
    if (isBank) {
      if (!rule?.canWithdraw) return setErr('Sending to a bank opens at Tier 2. Verify your BVN and NIN first.');
      if (!/^\d{10}$/.test(acct)) return setErr('Account numbers are 10 digits.');
    } else if (!found) return setErr('Enter the phone or Knock account number of the person you are paying.');
    if (amount < 100) return setErr('The minimum is ₦100.');
    if (amount > me.balance) return setErr(`Not enough balance. You have ${naira(me.balance)}.`);
    if (amount > left) return setErr(`You can send ${naira(left)} more today on Tier ${me.tier}.`);
    if (isBank) {
      const r = await run(() => assessWithdrawal('withdrawal', amount, 0, { type: 'bank', bank, account: acct }, { frozen: !!me.frozenAt, whitelistOnly: !!me.whitelistOnly }));
      if (r.action === 'block') return setErr(r.message ?? 'This payment is not allowed.');
    }
    setPin(true);
  };

  const send = async () => {
    setPin(false);
    setBusy(true);
    try {
      if (isBank) {
        const tx = sendToBank(bank, acct, amount, note, keep, assessment ?? undefined);
        if (tx.hold) done('Payment on hold', `${naira(amount)} is set aside while we run a quick security check. We'll let you know.`, tx.id);
        else done('Money sent', `${naira(amount)} is on its way to ${bankNameResolved} at ${bankName(bank)}.`, tx.id);
      } else {
        const tx = await sendToKnock(found!.account, found!.name, amount, note, keep);
        done('Money sent', `${found!.name} has ${naira(amount)} in their Knock balance now.`, tx.id);
      }
    } catch (x) {
      setErr(friendly(x));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title="Send money"
      footer={
        <Button onClick={next} disabled={busy || checking}>
          {busy ? 'Sending…' : checking ? 'Checking…' : amount > 0 ? `Send ${naira(amount)}` : 'Continue'}
        </Button>
      }
    >
      <Chips options={['Knock user', 'Bank account'] as ('Knock user' | 'Bank account')[]} value={to} onChange={(v) => (setTo(v), setErr(''))} />
      {saved.length > 0 && (
        <div className="bene-row" aria-label="Saved recipients">
          {saved.map((b) => (
            <button key={b.id} className="bene" onClick={() => pick(b)}>
              <Avatar name={b.name} size={44} />
              <span>{b.name.split(' ')[0]}</span>
            </button>
          ))}
        </div>
      )}
      {isBank ? (
        <>
          <Field label="Bank">
            <select value={bank} onChange={(e) => setBank(e.target.value)}>
              {banks.map(([c, n]) => (
                <option key={c} value={c}>
                  {n}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Account number">
            <input inputMode="numeric" maxLength={10} value={acct} onChange={(e) => setAcct(e.target.value.replace(/\D/g, ''))} placeholder="0123456789" />
          </Field>
          {bankNameResolved && (
            <div className="resolved">
              <Icon name="check" size={16} /> {bankNameResolved} <small>(sandbox name check)</small>
            </div>
          )}
          {!rule?.canWithdraw && (
            <Banner tone="warn">
              Sending to a bank opens at Tier 2.{' '}
              <a onClick={() => push('verify')} role="button">
                Verify now
              </a>
            </Banner>
          )}
        </>
      ) : (
        <>
          <Field label="Phone or Knock account number">
            <input inputMode="numeric" value={q} onChange={(e) => (setQ(e.target.value), setErr(''))} placeholder="0803 123 4567 or 50xxxxxxxx" />
          </Field>
          {looking && <p className="tiny">Looking them up…</p>}
          {found && (
            <div className="resolved">
              <Icon name="check" size={16} /> {found.name} <small>· Knock {found.account}</small>
            </div>
          )}
        </>
      )}
      <Field label="Amount (₦)" hint={`Balance ${naira(me.balance)} · You can send ${naira(left, 0)} more today`}>
        <input inputMode="decimal" value={amt} onChange={(e) => setAmt(fmtInput(e.target.value))} placeholder="0.00" />
      </Field>
      <Field label="Note (optional)">
        <input value={note} maxLength={80} onChange={(e) => setNote(e.target.value)} placeholder="What's it for?" />
      </Field>
      <label className="toggle-row">
        <span>
          <b>Save as a recipient</b>
          <small>Pay them again in one tap</small>
        </span>
        <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
      </label>
      {err && <p className="form-err">{err}</p>}
      {!isBank && <p className="tiny center">Knock to Knock is instant and free.</p>}
      <ReviewSheet
        open={pin}
        onClose={() => setPin(false)}
        amount={naira(amount)}
        rows={
          isBank
            ? [
                ['To', `${bankNameResolved} (sandbox name check)`],
                ['Bank', bankName(bank)],
                ['Account number', acct],
                ['Fee', naira(0)],
                ...(note.trim() ? ([['Note', note.trim()]] as [string, string][]) : []),
                ['Arrives', 'Usually within minutes'],
              ]
            : [
                ['To', found?.name ?? ''],
                ['Knock account', found?.account ?? ''],
                ['Fee', 'Free'],
                ...(note.trim() ? ([['Note', note.trim()]] as [string, string][]) : []),
                ['Arrives', 'Instantly'],
              ]
        }
        hold={isBank ? holdNote(assessment) : undefined}
        onOk={send}
      />
    </Screen>
  );
}

export function Recipients({ me }: { me: User }) {
  const list = me.beneficiaries ?? [];
  return (
    <Screen title="Saved recipients">
      {list.length === 0 ? (
        <Empty icon="user" title="No saved recipients" body="When you send money, keep 'Save as a recipient' on and they show up here." />
      ) : (
        <div className="list-card">
          {list.map((b) => (
            <div key={b.id} className="list-item">
              <Avatar name={b.name} size={40} />
              <button className="li-main" onClick={() => push('send', { kind: b.kind, account: b.account, bank: b.bank ?? '', name: b.name })}>
                <b>{b.name}</b>
                <small>{b.kind === 'knock' ? `Knock · ${b.account}` : `${bankName(b.bank ?? '')} · ${b.account}`}</small>
              </button>
              <button className="iconbtn" aria-label={`Remove ${b.name}`} onClick={() => (removeBeneficiary(b.id), toast('Removed'))}>
                <Icon name="close" size={18} />
              </button>
            </div>
          ))}
        </div>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// Rewards and invites

export function Rewards({ me }: { me: User }) {
  const rewards = useRewards();
  const [refs, setRefs] = useState<Referral[] | null>(null);
  useEffect(() => {
    myReferrals().then(setRefs, () => setRefs([]));
  }, []);
  const total = rewards.reduce((s, r) => s + Number(r.amount), 0);
  const code = referralCode(me);
  const link = inviteLink(me);
  const vol = tradeVolumeUsd(me);
  const share = async () => {
    const text = `Join me on Knock: Naira and dollars in one place. Use my code ${code} when you sign up.`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Knock', text, url: link });
        return;
      } catch {
        /* cancelled */
      }
    }
    copy(`${text} ${link}`, 'Invite link copied');
  };
  const welcome = rewards.find((r) => r.kind === 'welcome');
  return (
    <Screen title="Rewards">
      <section className="reward-card">
        <i className="bal-glow" aria-hidden="true" />
        <span>Bonus balance</span>
        <div className="bal">{naira(total, 0)}</div>
        <small>Rewards are kept here as bonus credit. They are not withdrawable.</small>
      </section>

      <h2 className="sec">Invite friends, earn ₦5,000</h2>
      <p className="muted">When a friend you invite passes $500 in completed dollar trades, you get ₦5,000.</p>
      <div className="code-box">
        <span>
          <small>Your code</small>
          <b>{code}</b>
        </span>
        <button className="iconbtn" onClick={() => copy(code, 'Code copied')} aria-label="Copy code">
          <Icon name="copy" size={20} />
        </button>
      </div>
      <Button onClick={share}>
        <Icon name="share" size={18} /> Share invite link
      </Button>

      <h2 className="sec">Your invites</h2>
      {refs === null ? (
        <p className="tiny">Loading…</p>
      ) : refs.length === 0 ? (
        <p className="muted">No one has joined with your code yet.</p>
      ) : (
        <div className="list-card">
          {refs.map((r, i) => (
            <div key={i} className="list-item static">
              <Avatar name={r.name} size={40} />
              <span className="li-main">
                <b>{r.name}</b>
                <small>{r.rewarded ? 'You earned ₦5,000' : `${usd(Math.min(500, r.volume_usd))} of $500 traded`}</small>
                {!r.rewarded && (
                  <span className="bar">
                    <i style={{ width: `${Math.min(100, (r.volume_usd / 500) * 100)}%` }} />
                  </span>
                )}
              </span>
              {r.rewarded && <Icon name="check" size={18} />}
            </div>
          ))}
        </div>
      )}

      <h2 className="sec">Welcome bonus</h2>
      <div className="list-item static">
        <span className="li-ic">
          <Icon name="sparkle" size={20} />
        </span>
        <span className="li-main">
          <b>{welcome ? '₦100 earned' : '₦100 after your first trade'}</b>
          <small>{welcome ? 'Thanks for your first trade.' : vol > 0 ? 'On its way…' : 'Buy or sell dollars once and it is yours.'}</small>
        </span>
        {!welcome && (
          <Button small kind="secondary" onClick={() => push('buyDollars')}>
            Buy dollars
          </Button>
        )}
      </div>

      {rewards.length > 0 && (
        <>
          <h2 className="sec">History</h2>
          <div className="list-card">
            {rewards.map((r) => (
              <div key={r.id} className="list-item static">
                <span className="li-ic">
                  <Icon name={r.kind === 'referral' ? 'user' : 'sparkle'} size={20} />
                </span>
                <span className="li-main">
                  <b>{r.note}</b>
                  <small>{new Date(r.created_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}</small>
                </span>
                <b className="pos">+{naira(Number(r.amount), 0)}</b>
              </div>
            ))}
          </div>
        </>
      )}
      <p className="tiny center">Terms apply. Self-referrals and fake accounts don't count.</p>
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// Tier 3: address and proof of address

export function Tier3({ me }: { me: User }) {
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('Lagos');
  const [doc, setDoc] = useState('Utility bill');
  const [file, setFile] = useState('');
  const [err, setErr] = useState('');
  if (me.tier < 2)
    return (
      <Screen title="Tier 3">
        <Empty icon="shield" title="Verify Tier 2 first" body="Tier 3 opens after your BVN and NIN are verified." />
        <Button onClick={() => push('verify')}>Verify BVN and NIN</Button>
      </Screen>
    );
  const submit = () => {
    setErr('');
    try {
      submitTier3({ address, city, state, doc, file });
      done('Address sent for review', "We're checking your proof of address. Tier 3 usually turns on within a few minutes, and we'll let you know.");
    } catch (x) {
      setErr(friendly(x));
    }
  };
  return (
    <Screen title="Upgrade to Tier 3" footer={<Button onClick={submit}>Submit for review</Button>}>
      <p className="muted">Confirm where you live to raise your daily limit to {naira(tierRules[3].daily, 0)}.</p>
      <Field label="House number and street">
        <input value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="street-address" placeholder="12 Adeola Odeku Street" />
      </Field>
      <div className="two">
        <Field label="City or town">
          <input value={city} onChange={(e) => setCity(e.target.value)} autoComplete="address-level2" placeholder="Victoria Island" />
        </Field>
        <Field label="State">
          <select value={state} onChange={(e) => setState(e.target.value)}>
            {nigerianStates.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Proof of address" hint="Dated in the last 3 months, showing your name and this address">
        <select value={doc} onChange={(e) => setDoc(e.target.value)}>
          {['Utility bill', 'Bank statement', 'Tenancy agreement', 'Government letter'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </Field>
      <label className={`upload${file ? ' has' : ''}`}>
        <Icon name={file ? 'check' : 'upload'} size={22} />
        <span>
          <b>{file || 'Add a photo or PDF'}</b>
          <small>{file ? 'Tap to change' : 'Take a photo or choose a file'}</small>
        </span>
        <input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0]?.name ?? '')} />
      </label>
      {err && <p className="form-err">{err}</p>}
      <Banner>Sandbox: the file stays on your phone and the check approves itself shortly after you submit.</Banner>
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// Statement

const day = 86_400_000;
const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const isoDay = (t: number) => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export function Statement({ me }: { me: User }) {
  const now = new Date();
  const presets: [string, number, number][] = [
    ['This month', new Date(now.getFullYear(), now.getMonth(), 1).getTime(), Date.now()],
    ['Last month', new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime(), new Date(now.getFullYear(), now.getMonth(), 1).getTime() - 1],
    ['Last 3 months', startOf(now) - 90 * day, Date.now()],
  ];
  const [pick, setPick] = useState('This month');
  const [from, setFrom] = useState(isoDay(presets[0][1]));
  const [to, setTo] = useState(isoDay(Date.now()));
  const range = (): [number, number] => {
    const p = presets.find((x) => x[0] === pick);
    if (p) return [p[1], p[2]];
    return [new Date(from + 'T00:00').getTime(), new Date(to + 'T23:59:59').getTime()];
  };
  const [a, b] = range();
  const rows = statementRows(me, a, b);
  const inflow = rows.filter((t) => t.usd === undefined && t.amount > 0 && t.status === 'completed').reduce((s, t) => s + t.amount, 0);
  const outflow = rows.filter((t) => t.usd === undefined && t.amount < 0 && t.status !== 'failed').reduce((s, t) => s - t.amount, 0);
  const label = `${new Date(a).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })} to ${new Date(b).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}`;

  const csv = () => {
    const blob = new Blob([statementCsv(me, a, b)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const el = document.createElement('a');
    el.href = url;
    el.download = `knock-statement-${isoDay(a)}-to-${isoDay(b)}.csv`;
    el.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const pdf = () => {
    const w = window.open('', '_blank');
    if (!w) return toast('Allow pop-ups to save the PDF');
    const tr = rows
      .map(
        (t) =>
          `<tr><td>${new Date(t.at).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</td><td>${escapeHtml(t.title)}<br><small>${t.ref}</small></td><td>${t.status}</td><td class="r">${t.usd !== undefined ? usd(t.usd) : naira(t.amount)}</td></tr>`,
      )
      .join('');
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Knock statement</title><style>
      body{font:14px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111814;margin:28px}h1{font-size:22px;margin:0 0 4px}p{margin:0;color:#56605a}
      .top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #00B140;padding-bottom:14px;margin-bottom:16px}
      .sum{display:flex;gap:28px;margin:14px 0 18px}.sum b{display:block;font-size:18px}table{width:100%;border-collapse:collapse}
      td,th{text-align:left;padding:9px 6px;border-bottom:1px solid #e6e9e7;vertical-align:top}th{font-size:12px;color:#56605a;text-transform:uppercase;letter-spacing:.04em}
      .r{text-align:right;white-space:nowrap}small{color:#8a948e}.foot{margin-top:20px;font-size:12px;color:#8a948e}
    </style></head><body><div class="top"><div><h1>Account statement</h1><p>${escapeHtml(me.name)} · Knock ${me.accountNumber} · 9PSB</p><p>${label}</p></div><b style="color:#00B140;font-size:20px">Knock</b></div>
    <div class="sum"><div><p>Money in</p><b>${naira(inflow)}</b></div><div><p>Money out</p><b>${naira(outflow)}</b></div><div><p>Balance now</p><b>${naira(me.balance)}</b></div></div>
    <table><tr><th>Date</th><th>Description</th><th>Status</th><th class="r">Amount</th></tr>${tr || '<tr><td colspan="4">No transactions in this period.</td></tr>'}</table>
    <p class="foot">Sandbox statement. No real money moved. Generated ${new Date().toLocaleString('en-NG')}.</p>
    <script>setTimeout(function(){print()},300)</script></body></html>`);
    w.document.close();
  };
  return (
    <Screen title="Statement">
      <Chips options={['This month', 'Last month', 'Last 3 months', 'Custom']} value={pick} onChange={setPick} />
      {pick === 'Custom' && (
        <div className="two">
          <Field label="From">
            <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="To">
            <input type="date" value={to} min={from} max={isoDay(Date.now())} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
      )}
      <div className="stmt">
        <small>{label}</small>
        <div>
          <span>
            Money in<b className="pos">{naira(inflow)}</b>
          </span>
          <span>
            Money out<b>{naira(outflow)}</b>
          </span>
        </div>
        <small>{rows.length} transactions</small>
      </div>
      <Button onClick={pdf}>
        <Icon name="download" size={18} /> Save as PDF
      </Button>
      <Button kind="secondary" onClick={csv}>
        Download spreadsheet (CSV)
      </Button>
    </Screen>
  );
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

// ---------------------------------------------------------------------------
// Receipt as an image you can share on WhatsApp

export async function shareReceiptImage(t: Tx, amountText: string, statusText: string, download = false) {
  const W = 720;
  const rows: [string, string][] = [
    ...t.details,
    ['Date', new Date(t.at).toLocaleString('en-NG')],
    ['Reference', t.ref],
    ['Transaction ID', t.id],
    ...(t.onchain ? ([['Network', `${t.onchain.asset} on ${t.onchain.network}`], ['Tx hash', `${t.onchain.hash.slice(0, 14)}…${t.onchain.hash.slice(-10)}`]] as [string, string][]) : []),
  ];
  const H = 380 + rows.length * 62 + 90;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const font = (w: number, px: number) => `${w} ${px}px Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
  g.fillStyle = '#f2f5f3';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#ffffff';
  roundRect(g, 32, 32, W - 64, H - 64, 28);
  g.fill();
  g.fillStyle = '#00B140';
  g.font = font(800, 30);
  g.fillText('Knock', 72, 100);
  g.fillStyle = '#56605a';
  g.font = font(500, 22);
  g.textAlign = 'right';
  g.fillText('Transaction receipt', W - 72, 100);
  g.textAlign = 'center';
  g.fillStyle = t.status === 'failed' ? '#c62828' : t.status === 'pending' ? '#b26a00' : '#00843a';
  g.font = font(650, 22);
  g.fillText(statusText, W / 2, 170);
  g.fillStyle = '#111814';
  g.font = font(750, 54);
  g.fillText(amountText, W / 2, 238);
  g.fillStyle = '#56605a';
  g.font = font(500, 24);
  g.fillText(t.title.length > 44 ? t.title.slice(0, 43) + '…' : t.title, W / 2, 284);
  g.strokeStyle = '#e6e9e7';
  g.setLineDash([8, 8]);
  g.beginPath();
  g.moveTo(72, 320);
  g.lineTo(W - 72, 320);
  g.stroke();
  g.setLineDash([]);
  let y = 372;
  for (const [k, v] of rows) {
    g.textAlign = 'left';
    g.fillStyle = '#8a948e';
    g.font = font(500, 22);
    g.fillText(k, 72, y);
    g.textAlign = 'right';
    g.fillStyle = '#111814';
    g.font = font(600, 22);
    g.fillText(v.length > 30 ? v.slice(0, 29) + '…' : v, W - 72, y);
    y += 62;
  }
  g.textAlign = 'center';
  g.fillStyle = '#8a948e';
  g.font = font(500, 18);
  g.fillText('Sandbox receipt · Support +44 7575 895007', W / 2, H - 70);
  const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
  const file = new File([blob], `knock-receipt-${t.ref}.png`, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (!download && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: 'Knock receipt' });
      return;
    } catch {
      /* cancelled: fall back to download */
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('Receipt saved');
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// Security centre: two-step login, Face ID / fingerprint, devices and login activity,
// withdrawal addresses (whitelist), account freeze. Plus the login code screen,
// "lost your phone" freeze, and sending USDT/USDC to a saved address.
import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { banks, bankName, tierRules } from '../lib/catalog';
import { back, push, replace } from '../lib/nav';
import { devOn } from '../lib/dev';
import { haptic } from '../lib/feel';
import {
  completeMfa,
  emergencyFreeze,
  freeze,
  logOut,
  mode,
  resolveAccountName,
  sendFeeUsd,
  sendStable,
  setSavedOnly,
  stableChains,
  unfreeze,
  usd,
  User,
} from '../lib/store';
import {
  addAddress,
  addPasskey,
  assessWithdrawal,
  Assessment,
  COOLING_HOURS,
  deletePasskey,
  Device,
  deviceId,
  listAddresses,
  listDevices,
  listLogins,
  listPasskeys,
  LoginEvent,
  Passkey,
  passkeysEnabled,
  removeAddress,
  removeTotp,
  revokeDevice,
  revokeOtherDevices,
  onAddressesChanged,
  ruleText,
  SavedAddress,
  skipCooling,
  startTotp,
  Totp,
  totpFactors,
  verifyTotp,
} from '../lib/security';
import { Banner, Button, Chips, CoinBadge, copy, Empty, Field, Mark, PinSheet, Qr, ReviewSheet, Screen, Sheet, toast, tone } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { done } from './Money';

const cloud = mode === 'cloud';
const when = (iso: string | number) => new Date(iso).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 2 ? 'Active now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : when(iso);
};

function Item({ icon, title, sub, right, onClick, danger }: { icon: string; title: ReactNode; sub?: ReactNode; right?: ReactNode; onClick?: () => void; danger?: boolean }) {
  return (
    <button className={`list-item${onClick ? '' : ' static'}${danger ? ' danger' : ''}`} onClick={onClick}>
      <span className={`li-ic ${tone(icon)}`}>
        <Icon name={icon} size={20} />
      </span>
      <span className="li-main">
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </span>
      {right}
      {onClick && <Icon name="chevron" size={18} />}
    </button>
  );
}

const Status = ({ on, children }: { on: boolean; children: ReactNode }) => <span className={`sec-status${on ? ' on' : ''}`}>{children}</span>;

// ---------------------------------------------------------------------------
// Security centre

export function Security({ me }: { me: User }) {
  const [totp, setTotp] = useState<Totp[] | null>(null);
  const [keys, setKeys] = useState<Passkey[] | null>(null);
  const [pk, setPk] = useState(false);
  useEffect(() => {
    if (!cloud) return;
    totpFactors().then(setTotp, () => setTotp([]));
    passkeysEnabled().then((on) => {
      setPk(on);
      if (on) listPasskeys().then(setKeys, () => setKeys([]));
    });
  }, []);
  const frozen = !!me.frozenAt;
  return (
    <Screen title="Security">
      {frozen && (
        <button className="frozen-line" onClick={() => push('freeze')}>
          <Icon name="snow" size={18} />
          <span>Your account is frozen. Nothing can leave it.</span>
          <b>Unfreeze</b>
        </button>
      )}
      <h2 className="sec">Logging in</h2>
      <div className="list-card">
        <Item icon="key" title="Password" sub="Used to log in on any device" onClick={() => push('changePassword')} />
        <Item
          icon="lock"
          title="Two-step login"
          sub="A 6-digit code from an authenticator app at every login"
          right={totp && <Status on={totp.length > 0}>{totp.length ? 'On' : 'Off'}</Status>}
          onClick={() => push('twoFactor')}
        />
        <Item
          icon="fingerprint"
          title="Face ID or fingerprint"
          sub="Log in with your phone's screen lock"
          right={cloud && <Status on={!!keys?.length}>{!pk ? 'Soon' : keys?.length ? 'On' : 'Off'}</Status>}
          onClick={() => push('passkeys')}
        />
      </div>
      <h2 className="sec">Payments</h2>
      <div className="list-card">
        <Item icon="settings" title="Transaction PIN" sub="Approves every payment, trade and withdrawal" onClick={() => push('changePin')} />
        <Item icon="pin" title="Withdrawal addresses" sub={`Saved banks and wallets, usable ${COOLING_HOURS} h after you add them`} onClick={() => push('addresses')} />
      </div>
      <h2 className="sec">Activity</h2>
      <div className="list-card">
        <Item icon="devices" title="Devices and login activity" sub="See where you're signed in, sign out other devices" onClick={() => push('devices')} />
      </div>
      <div className="list-card">
        <Item icon="snow" title={frozen ? 'Unfreeze account' : 'Freeze account'} sub={frozen ? 'Needs your password' : 'Stop all money leaving your account at once'} onClick={() => push('freeze')} danger={!frozen} />
      </div>
      <p className="tiny center">
        Forgot your PIN? Message support on WhatsApp and we'll help you reset it. Knock staff will never ask for your PIN, password or codes.
      </p>
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// Two-step login (TOTP)

export function TwoFactor() {
  const [list, setList] = useState<Totp[] | null>(null);
  const [setup, setSetup] = useState<{ factorId: string; uri: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => totpFactors().then(setList, (e) => setErr((e as Error).message));
  useEffect(() => {
    if (cloud) void load();
  }, []);
  if (!cloud)
    return (
      <Screen title="Two-step login">
        <Empty icon="lock" title="Online accounts only" body="Two-step login works on your online Knock account, not on this browser-only sandbox." />
      </Screen>
    );
  const begin = async () => {
    setErr('');
    setBusy(true);
    try {
      setSetup(await startTotp());
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const finish = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!setup) return;
    setErr('');
    setBusy(true);
    try {
      await verifyTotp(setup.factorId, code.trim());
      haptic('success');
      toast('Two-step login is on');
      setSetup(null);
      setCode('');
      await load();
    } catch (x) {
      haptic('error');
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: string) => {
    setErr('');
    setBusy(true);
    try {
      await removeTotp(id);
      toast('Two-step login is off');
      await load();
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const on = !!list?.length;
  return (
    <Screen title="Two-step login">
      {setup ? (
        <form onSubmit={finish} className="stack-gap">
          <p className="muted">
            <b>1.</b> Open an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, Authy) and scan this code.
          </p>
          <div className="qr-box">
            <Qr text={setup.uri} size={190} />
          </div>
          <p className="tiny center">
            Can't scan? Enter this key:{' '}
            <span className="mono" onClick={() => copy(setup.secret, 'Key copied')} role="button">
              {setup.secret.match(/.{1,4}/g)?.join(' ')}
            </span>
          </p>
          <p className="muted">
            <b>2.</b> Type the 6-digit code it shows.
          </p>
          <Field label="Code">
            <input className="code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
          </Field>
          {err && <p className="form-err">{err}</p>}
          <Button type="submit" disabled={busy || code.length !== 6}>
            {busy ? 'Checking…' : 'Turn on two-step login'}
          </Button>
          <Button kind="ghost" onClick={() => setSetup(null)}>
            Cancel
          </Button>
        </form>
      ) : (
        <>
          <div className="sec-hero">
            <span className={`li-ic ${tone('lock')}`}>
              <Icon name="lock" size={26} />
            </span>
            <h2>{on ? 'Two-step login is on' : 'Add a second lock'}</h2>
            <p className="muted">
              {on
                ? 'Every new login asks for a 6-digit code from your authenticator app, so a stolen password alone is not enough.'
                : 'After your password, Knock asks for a 6-digit code from an app on your phone. Someone who steals your password still cannot get in.'}
            </p>
          </div>
          {list === null ? (
            <p className="tiny center">Loading…</p>
          ) : on ? (
            <div className="list-card">
              {list.map((f) => (
                <Item key={f.id} icon="lock" title="Authenticator app" sub={`Added ${when(f.created)}`} right={<Status on>On</Status>} />
              ))}
            </div>
          ) : null}
          {err && <p className="form-err">{err}</p>}
          {list !== null &&
            (on ? (
              <Button kind="danger" disabled={busy} onClick={() => remove(list[0].id)}>
                Turn off two-step login
              </Button>
            ) : (
              <Button disabled={busy} onClick={begin}>
                {busy ? 'Starting…' : 'Set up two-step login'}
              </Button>
            ))}
          <p className="tiny center">Lost your authenticator? Contact support on WhatsApp from Help & support. We verify your identity before removing it.</p>
        </>
      )}
    </Screen>
  );
}

/** Shown after the password (or passkey) when two-step login is on. */
export function MfaGate() {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await completeMfa(code.trim());
    } catch (x) {
      haptic('error');
      setErr((x as Error).message);
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="auth" onSubmit={submit}>
      <Mark size={40} />
      <h1>Enter your code</h1>
      <p className="muted">Open your authenticator app and type the 6-digit code for Knock.</p>
      <Field label="Code">
        <input className="code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
      </Field>
      {err && <p className="form-err">{err}</p>}
      <Button type="submit" disabled={busy || code.length !== 6}>
        {busy ? 'Checking…' : 'Continue'}
      </Button>
      <Button kind="ghost" onClick={logOut}>
        Use a different account
      </Button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Passkeys (Face ID / fingerprint)

export function Passkeys() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [list, setList] = useState<Passkey[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => listPasskeys().then(setList);
  useEffect(() => {
    passkeysEnabled().then((on) => {
      setEnabled(on);
      if (on) void load();
    });
  }, []);
  const add = async () => {
    setErr('');
    setBusy(true);
    try {
      await addPasskey();
      haptic('success');
      toast('Face ID / fingerprint login is on');
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const del = async (id: string) => {
    setBusy(true);
    try {
      await deletePasskey(id);
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen title="Face ID or fingerprint">
      <div className="sec-hero">
        <span className={`li-ic ${tone('fingerprint')}`}>
          <Icon name="fingerprint" size={26} />
        </span>
        <h2>Log in with a look or a touch</h2>
        <p className="muted">Use Face ID, Touch ID, your fingerprint or your phone's screen lock instead of typing your password. Your fingerprint and face never leave your phone.</p>
      </div>
      {!cloud || enabled === false ? (
        <Banner>{!cloud ? 'This works on your online Knock account, not on this browser-only sandbox.' : 'Face ID and fingerprint login is coming soon. Log in with your password for now.'}</Banner>
      ) : enabled === null ? (
        <p className="tiny center">Loading…</p>
      ) : (
        <>
          {list.length > 0 && (
            <div className="list-card">
              {list.map((k) => (
                <Item
                  key={k.id}
                  icon="fingerprint"
                  title={k.friendly_name || 'Passkey'}
                  sub={`Added ${when(k.created_at)}${k.last_used_at ? ` · last used ${when(k.last_used_at)}` : ''}`}
                  right={
                    <button className="link-btn" onClick={() => del(k.id)} disabled={busy}>
                      Remove
                    </button>
                  }
                />
              ))}
            </div>
          )}
          {err && <p className="form-err">{err}</p>}
          <Button onClick={add} disabled={busy}>
            {busy ? 'Waiting for your phone…' : list.length ? 'Add this device too' : 'Set up on this phone'}
          </Button>
          <p className="tiny center">Two-step login still asks for your code after Face ID or fingerprint if you turned it on.</p>
        </>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// Devices and login activity

export function Devices() {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [logins, setLogins] = useState<LoginEvent[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const load = async () => {
    try {
      const [d, l] = await Promise.all([listDevices(), listLogins()]);
      setDevices(d);
      setLogins(l);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  useEffect(() => {
    if (cloud) void load();
  }, []);
  if (!cloud)
    return (
      <Screen title="Devices">
        <Empty icon="devices" title="Online accounts only" body="Device and login history works on your online Knock account." />
      </Screen>
    );
  const here = deviceId();
  const active = (devices ?? []).filter((d) => !d.revoked_at);
  const others = active.filter((d) => d.device_id !== here);
  const out = async (id?: string) => {
    setErr('');
    setBusy(id ?? 'all');
    try {
      if (id) await revokeDevice(id);
      else await revokeOtherDevices();
      haptic('success');
      toast(id ? 'Device signed out' : 'Other devices signed out');
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  return (
    <Screen title="Devices and activity">
      <h2 className="sec">Signed in</h2>
      {devices === null ? (
        <p className="tiny center">Loading…</p>
      ) : (
        <div className="list-card">
          {active
            .sort((a, b) => (a.device_id === here ? -1 : b.device_id === here ? 1 : 0))
            .map((d) => (
              <Item
                key={d.device_id}
                icon={/iPhone|Android|iPad/.test(d.label) ? 'phone' : 'devices'}
                title={
                  <>
                    {d.label} {d.device_id === here && <span className="sec-status on">This device</span>}
                  </>
                }
                sub={`${d.device_id === here ? 'Active now' : ago(d.last_seen)}${d.ip ? ` · IP ${d.ip}` : ''} · first seen ${when(d.first_seen)}`}
                right={
                  d.device_id !== here && (
                    <button className="link-btn" disabled={!!busy} onClick={() => out(d.device_id)}>
                      {busy === d.device_id ? '…' : 'Sign out'}
                    </button>
                  )
                }
              />
            ))}
        </div>
      )}
      {err && <p className="form-err">{err}</p>}
      {others.length > 0 && (
        <Button kind="secondary" disabled={!!busy} onClick={() => out()}>
          {busy === 'all' ? 'Signing out…' : `Sign out all other devices (${others.length})`}
        </Button>
      )}
      <h2 className="sec">Recent logins</h2>
      {logins.length === 0 ? (
        <p className="tiny">No logins recorded yet. New logins show here.</p>
      ) : (
        <div className="list-card">
          {logins.map((l) => (
            <Item
              key={l.id}
              icon={l.method === 'passkey' ? 'fingerprint' : 'key'}
              title={
                <>
                  {l.label}
                  {l.new_device && <span className="tag-new">New device</span>}
                </>
              }
              sub={`${when(l.created_at)} · ${l.method === 'passkey' ? 'Face ID / fingerprint' : 'Password'}${l.ip ? ` · IP ${l.ip}` : ''}`}
            />
          ))}
        </div>
      )}
      <p className="tiny center">Don't recognise a login? Sign that device out, change your password and turn on two-step login. If money is at risk, freeze your account.</p>
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// Withdrawal addresses (whitelist)

export function Addresses({ me }: { me: User }) {
  const [list, setList] = useState<SavedAddress[] | null>(null);
  const [err, setErr] = useState('');
  const [pwSheet, setPwSheet] = useState(false);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => listAddresses().then(setList, (e) => setErr((e as Error).message));
  useEffect(() => {
    void load();
    return onAddressesChanged(() => void load());
  }, []);
  const del = async (id: string) => {
    try {
      await removeAddress(id);
      toast('Address removed');
      await load();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const toggle = async (on: boolean, password?: string) => {
    setErr('');
    setBusy(true);
    try {
      await setSavedOnly(on, password);
      toast(on ? 'Bank withdrawals now go to saved accounts only' : 'Saved accounts only is off');
      setPwSheet(false);
      setPw('');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const now = Date.now();
  const nameOf = (a: SavedAddress) => (a.kind === 'bank' ? `${a.account_name ?? ''} · ${bankName(a.bank ?? '')} ${a.account}` : `${a.asset} on ${a.chain}`);
  return (
    <Screen title="Withdrawal addresses">
      <p className="muted">
        USDT and USDC can only be sent to wallets saved here. A new address can be used {COOLING_HOURS} hours after you add it, so if someone gets into your account they cannot drain it straight away.
      </p>
      <label className="toggle-row">
        <span>
          <b>Saved accounts only for bank withdrawals</b>
          <small>Naira withdrawals and cash-outs can only go to bank accounts saved here</small>
        </span>
        <input type="checkbox" checked={!!me.whitelistOnly} disabled={busy} onChange={(e) => (e.target.checked ? void toggle(true) : setPwSheet(true))} />
      </label>
      {list === null ? (
        <p className="tiny center">Loading…</p>
      ) : list.length === 0 ? (
        <Empty icon="pin" title="No saved addresses" body="Add the bank accounts and wallets you withdraw to." />
      ) : (
        <div className="list-card">
          {list.map((a) => {
            const wait = new Date(a.active_at).getTime() > now;
            return (
              <div key={a.id} className="list-item static">
                <span className={`li-ic ${tone(a.kind === 'bank' ? 'bank' : 'dollar')}`}>{a.kind === 'bank' ? <Icon name="bank" size={20} /> : <CoinBadge symbol={a.asset ?? 'USDT'} size={22} />}</span>
                <span className="li-main">
                  <b>{a.label || nameOf(a)}</b>
                  <small className={a.kind === 'crypto' ? 'mono' : ''}>{a.kind === 'crypto' ? a.address : nameOf(a)}</small>
                  <small className={wait ? 'addr-wait' : ''}>{wait ? `Usable from ${when(a.active_at)}` : `Active · added ${when(a.created_at)}`}</small>
                  {wait && !cloud && devOn() && (
                    <button className="link-btn" onClick={() => (skipCooling(a.id), void load())}>
                      Sandbox: skip the wait
                    </button>
                  )}
                </span>
                <button className="link-btn" onClick={() => del(a.id)}>
                  Remove
                </button>
              </div>
            );
          })}
        </div>
      )}
      {err && <p className="form-err">{err}</p>}
      <Button onClick={() => push('addAddress', { kind: 'crypto' })}>Add a USDT / USDC wallet</Button>
      <Button kind="secondary" onClick={() => push('addAddress', { kind: 'bank' })}>
        Add a bank account
      </Button>
      <Sheet open={pwSheet} onClose={() => setPwSheet(false)} title="Turn off saved accounts only?">
        <p className="muted">Enter your password. Anyone with your phone could otherwise send money to a new account.</p>
        <Field label="Password">
          <input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        </Field>
        {err && <p className="form-err">{err}</p>}
        <Button kind="danger" disabled={busy || !pw} onClick={() => toggle(false, pw)}>
          {busy ? 'Checking…' : 'Turn off'}
        </Button>
      </Sheet>
    </Screen>
  );
}

export function AddAddress({ kind: k0 }: { kind?: string }) {
  const [kind, setKind] = useState<'Wallet' | 'Bank account'>(k0 === 'bank' ? 'Bank account' : 'Wallet');
  const [asset, setAsset] = useState<'USDT' | 'USDC'>('USDT');
  const [chain, setChain] = useState(stableChains.USDT[0]);
  const [address, setAddress] = useState('');
  const [bank, setBank] = useState('058');
  const [account, setAccount] = useState('');
  const [label, setLabel] = useState('');
  const [err, setErr] = useState('');
  const [pin, setPin] = useState(false);
  const isBank = kind === 'Bank account';
  const name = isBank ? resolveAccountName(bank, account) : '';
  const input = isBank
    ? { kind: 'bank' as const, label: label.trim(), bank, account, account_name: name }
    : { kind: 'crypto' as const, label: label.trim(), asset, chain, address: address.trim() };
  const next = () => {
    setErr('');
    if (isBank && !/^\d{10}$/.test(account)) return setErr('Account numbers are 10 digits.');
    if (!isBank && address.trim().length < 20) return setErr('Paste the full wallet address.');
    setPin(true);
  };
  const save = async () => {
    setPin(false);
    try {
      await addAddress(input);
      haptic('success');
      toast(`Saved. You can use it from ${when(Date.now() + COOLING_HOURS * 3600_000)}`);
      back();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Screen title="Add withdrawal address" footer={<Button onClick={next}>Save address</Button>}>
      <Chips options={['Wallet', 'Bank account'] as ('Wallet' | 'Bank account')[]} value={kind} onChange={(v) => (setKind(v), setErr(''))} />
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
          <Field label="Account number" hint={name ? `${name} (sandbox name check)` : undefined}>
            <input inputMode="numeric" maxLength={10} value={account} onChange={(e) => setAccount(e.target.value.replace(/\D/g, ''))} placeholder="0123456789" />
          </Field>
        </>
      ) : (
        <>
          <Chips options={['USDT', 'USDC'] as ('USDT' | 'USDC')[]} value={asset} onChange={(a) => (setAsset(a), setChain(stableChains[a][0]))} />
          <Field label="Network" hint="Must match the wallet's network, or the money is lost.">
            <select value={chain} onChange={(e) => setChain(e.target.value)}>
              {stableChains[asset].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="Wallet address">
            <input className="mono" value={address} onChange={(e) => setAddress(e.target.value.trim())} placeholder={chain === 'Tron' ? 'T…' : '0x…'} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          </Field>
        </>
      )}
      <Field label="Name (optional)">
        <input value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} placeholder={isBank ? 'My GTBank' : 'My Binance wallet'} />
      </Field>
      {err && <p className="form-err">{err}</p>}
      <Banner>For your safety, a new address can be used {COOLING_HOURS} hours after you add it. We'll notify you when it's added, so you'd know if it wasn't you.</Banner>
      <PinSheet open={pin} onClose={() => setPin(false)} title="Enter your PIN to save" summary={<>Save {isBank ? `${bankName(bank)} ${account}` : `${asset} on ${chain}`}</>} onOk={save} />
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// Account freeze

export function Freeze({ me }: { me: User }) {
  const frozen = !!me.frozenAt;
  const [confirm, setConfirm] = useState(false);
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const [needCode, setNeedCode] = useState(false);
  const [pin, setPin] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const doFreeze = async () => {
    setConfirm(false);
    setBusy(true);
    try {
      await freeze('Frozen by the customer in the app');
      haptic('success');
      toast('Account frozen');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const doUnfreeze = async () => {
    setPin(false);
    setErr('');
    setBusy(true);
    try {
      await unfreeze(pw, code || undefined);
      haptic('success');
      toast('Account unfrozen');
      setPw('');
      setCode('');
      setNeedCode(false);
    } catch (e) {
      const m = (e as Error).message;
      if (m === 'NEED_TOTP') {
        setNeedCode(true);
        setErr('Enter the code from your authenticator app too.');
      } else setErr(m);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen title={frozen ? 'Unfreeze account' : 'Freeze account'}>
      <div className="sec-hero">
        <span className={`li-ic ${tone('snow')}`}>
          <Icon name="snow" size={26} />
        </span>
        <h2>{frozen ? 'Your account is frozen' : 'Freeze your account'}</h2>
        <p className="muted">
          {frozen
            ? `Frozen since ${when(me.frozenAt!)}. Money can still come in, but nothing can leave until you unfreeze.`
            : 'Lost your phone, or think someone knows your PIN or password? Freezing stops every withdrawal, send, trade and bill payment at once, and signs out your other devices. Money can still come in.'}
        </p>
      </div>
      {frozen ? (
        <>
          <Field label="Password">
            <input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
          </Field>
          {needCode && (
            <Field label="Authenticator code">
              <input className="code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            </Field>
          )}
          {err && <p className="form-err">{err}</p>}
          <Button disabled={busy || !pw || (needCode && code.length !== 6)} onClick={() => setPin(true)}>
            {busy ? 'Unfreezing…' : 'Unfreeze my account'}
          </Button>
          <p className="tiny center">Did not freeze it yourself? Don't unfreeze. Contact support from Help & support.</p>
          <PinSheet open={pin} onClose={() => setPin(false)} title="Enter your PIN to unfreeze" onOk={doUnfreeze} />
        </>
      ) : (
        <>
          {err && <p className="form-err">{err}</p>}
          <Button kind="danger" disabled={busy} onClick={() => setConfirm(true)}>
            {busy ? 'Freezing…' : 'Freeze my account now'}
          </Button>
          <p className="tiny center">To unfreeze later you'll need your password{cloud ? ', your PIN and, if it is on, your authenticator code' : ' and your PIN'}.</p>
          <Sheet open={confirm} onClose={() => setConfirm(false)} title="Freeze your account?">
            <p className="muted">Nothing will be able to leave your account until you unfreeze it. Your other devices will be signed out.</p>
            <Button kind="danger" onClick={doFreeze}>
              Yes, freeze it
            </Button>
            <Button kind="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
          </Sheet>
        </>
      )}
    </Screen>
  );
}

/** "Lost your phone?" from the login screen: freeze with just email and password. */
export function EmergencyFreeze({ back: goBack }: { back: () => void }) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await emergencyFreeze(email, pw);
      setOk(true);
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="auth" onSubmit={submit}>
      <button type="button" className="iconbtn" onClick={goBack} aria-label="Back">
        <Icon name="back" />
      </button>
      <h1>Freeze your account</h1>
      {ok ? (
        <>
          <p className="muted">Done. Your account is frozen and every device is signed out. Money can still come in. Log in on your new phone and unfreeze it with your password and PIN when you're ready.</p>
          <Button onClick={goBack}>Back to log in</Button>
        </>
      ) : (
        <>
          <p className="muted">Lost your phone or think someone else is using your account? Enter your email and password to stop all money leaving it right now.</p>
          <Field label="Email">
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" />
          </Field>
          <Field label="Password">
            <input value={pw} onChange={(e) => setPw(e.target.value)} type="password" autoComplete="current-password" />
          </Field>
          {err && <p className="form-err">{err}</p>}
          <Button type="submit" kind="danger" disabled={busy || !email || !pw}>
            {busy ? 'Freezing…' : 'Freeze my account'}
          </Button>
          <p className="tiny center">Forgot your password too? Contact support on {`+44 7575 895007`}.</p>
        </>
      )}
    </form>
  );
}

// ---------------------------------------------------------------------------
// Withdrawal review: risk check, then the confirmation step, then the PIN.

export function useWithdrawalCheck() {
  const [a, setA] = useState<Assessment | null>(null);
  const [checking, setChecking] = useState(false);
  const run = async (fn: () => Promise<Assessment>) => {
    setChecking(true);
    try {
      const r = await fn();
      setA(r);
      return r;
    } catch (e) {
      const r: Assessment = { action: 'block', message: (e as Error).message };
      setA(r);
      return r;
    } finally {
      setChecking(false);
    }
  };
  return { assessment: a, checking, run, reset: () => setA(null) };
}

/** The hold explanation for the confirmation sheet, or nothing when the payment is not held. */
export const holdNote = (a: Assessment | null) => (a?.action === 'hold' ? <HoldNotice a={a} /> : undefined);

export function HoldNotice({ a }: { a: Assessment | null }) {
  if (a?.action !== 'hold') return null;
  return (
    <>
      <b>This payment will be held for a quick security check.</b> The money is set aside, not sent. We usually finish within a few hours and tell you. You can cancel it any time before then.
      {a.rules?.length ? (
        <ul className="hold-why">
          {a.rules.map((r) => (
            <li key={r}>{ruleText[r] ?? r}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Send USDT / USDC to a saved wallet

export function SendCrypto({ me }: { me: User }) {
  const [list, setList] = useState<SavedAddress[] | null>(null);
  const [pick, setPick] = useState<SavedAddress | null>(null);
  const [amt, setAmt] = useState('');
  const [err, setErr] = useState('');
  const [review, setReview] = useState(false);
  const { assessment, checking, run } = useWithdrawalCheck();
  useEffect(() => {
    const load = () =>
      listAddresses().then((l) => {
        const w = l.filter((a) => a.kind === 'crypto');
        setList(w);
        setPick(w.find((a) => new Date(a.active_at).getTime() <= Date.now()) ?? null);
      }, (e) => setErr((e as Error).message));
    void load();
    return onAddressesChanged(() => void load());
  }, []);
  const verified = !!tierRules[me.tier]?.canWithdraw;
  const amount = Number(amt.replace(/[^\d.]/g, '')) || 0;
  const fee = pick ? sendFeeUsd[pick.chain ?? ''] ?? 1 : 0;
  const total = Math.round((amount + fee) * 100) / 100;
  if (!verified)
    return (
      <Screen title="Send USDT / USDC">
        <Empty icon="shield" title="Verify to send" body="Sending crypto out opens at Tier 2. Verify your BVN and NIN, it takes a minute." />
        <Button onClick={() => replace('verify')}>Verify now</Button>
      </Screen>
    );
  const next = async () => {
    setErr('');
    if (!pick) return setErr('Choose a saved wallet.');
    if (amount < 5) return setErr('The minimum send is $5.');
    if (total > me.usd + 1e-9) return setErr(`Not enough dollars. You need ${usd(total)} including the ${usd(fee)} network fee.`);
    const r = await run(() => assessWithdrawal('usd_send', 0, total, { type: 'crypto', asset: pick.asset ?? 'USDT', chain: pick.chain ?? '', address: pick.address ?? '' }, { frozen: !!me.frozenAt, whitelistOnly: !!me.whitelistOnly }));
    if (r.action === 'block') return setErr(r.message ?? 'This payment is not allowed.');
    setReview(true);
  };
  const send = () => {
    setReview(false);
    try {
      const tx = sendStable({ asset: (pick!.asset as 'USDT' | 'USDC') ?? 'USDT', chain: pick!.chain ?? '', address: pick!.address ?? '', label: pick!.label, amount }, assessment ?? undefined);
      done(tx.hold ? 'Payment on hold' : `${pick!.asset} sent`, tx.hold ? `${usd(amount)} is set aside while we run a quick security check. We'll let you know.` : `${usd(amount)} ${pick!.asset} is on its way to ${pick!.label || 'your wallet'} on ${pick!.chain}.`, tx.id);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Screen title="Send USDT / USDC" footer={<Button onClick={next} disabled={checking || !pick}>{checking ? 'Checking…' : 'Continue'}</Button>}>
      {list === null ? (
        <p className="tiny center">Loading…</p>
      ) : list.length === 0 ? (
        <>
          <Empty icon="pin" title="Save a wallet first" body={`For your safety, crypto can only go to wallets you saved in Security. A new wallet can be used ${COOLING_HOURS} hours after you add it.`} />
          <Button onClick={() => push('addAddress', { kind: 'crypto' })}>Add a wallet</Button>
        </>
      ) : (
        <>
          <p className="muted">Dollar balance: {usd(me.usd)}</p>
          <div className="list-card">
            {list.map((a) => {
              const wait = new Date(a.active_at).getTime() > Date.now();
              return (
                <button key={a.id} className={`list-item${pick?.id === a.id ? ' picked' : ''}`} disabled={wait} onClick={() => setPick(a)}>
                  <span className="li-ic">
                    <CoinBadge symbol={a.asset ?? 'USDT'} size={22} />
                  </span>
                  <span className="li-main">
                    <b>
                      {a.label || `${a.asset} wallet`} <small>· {a.chain}</small>
                    </b>
                    <small className="mono">{a.address}</small>
                    {wait && <small className="addr-wait">Usable from {when(a.active_at)}</small>}
                  </span>
                  {pick?.id === a.id && <Icon name="check" size={18} />}
                </button>
              );
            })}
          </div>
          <Button kind="ghost" onClick={() => push('addresses')}>
            Manage saved wallets
          </Button>
          <Field label="Amount ($)" hint={pick ? `Network fee ${usd(fee)} (sandbox estimate) · total ${usd(total)}` : undefined}>
            <input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ''))} placeholder="50.00" />
          </Field>
        </>
      )}
      {err && <p className="form-err">{err}</p>}
      {pick && (
        <ReviewSheet
          open={review}
          onClose={() => setReview(false)}
          onOk={send}
          amount={`${usd(amount)} ${pick.asset}`}
          rows={[
            ['To', pick.label || 'Saved wallet'],
            ['Address', <span className="mono">{pick.address}</span>],
            ['Network', pick.chain ?? ''],
            ['Network fee', usd(fee)],
            ['Total from your balance', usd(total)],
            ['Arrives', 'Usually within minutes'],
          ]}
          warning={`Only send to a ${pick.chain} wallet that accepts ${pick.asset}. Crypto sent to the wrong network cannot be recovered.`}
          hold={holdNote(assessment)}
        />
      )}
    </Screen>
  );
}

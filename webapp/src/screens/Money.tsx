import React, { useEffect, useState } from 'react';
import { friendly } from '../lib/errors';
import { banks, bankName, tierRules } from '../lib/catalog';
import { goHome, push, replace, reset } from '../lib/nav';
import { cancelHeld, explorerUrl, markNoticesRead, naira, resolveAccountName, simulateDeposit, Tx, User, verifyIdentity, withdraw } from '../lib/store';
import { assessWithdrawal, ruleText } from '../lib/security';
import { holdNote, useWithdrawalCheck } from './SecurityCenter';
import { Avatar, Banner, Button, Confetti, copy, Empty, Field, fmtInput, parseAmount, ReviewSheet, Rows, Screen, toast } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { DepositSteps } from './Dollars';
import { txAmount, txStatus } from './Tabs';
import { shareReceiptImage } from './More';
import { SUPPORT_PHONE, SUPPORT_TEL, WHATSAPP } from './Legal';

export function Deposit({ me }: { me: User }) {
  const [amt, setAmt] = useState('');
  return (
    <Screen title="Deposit">
      <p className="muted">Transfer to your Knock account number from any Nigerian bank. It lands in your balance automatically.</p>
      <div className="acct-card">
        <small>Account number</small>
        <div className="acct-num">
          <b>{me.accountNumber}</b>
          <button className="iconbtn" onClick={() => copy(me.accountNumber, 'Account number copied')} aria-label="Copy">
            <Icon name="copy" />
          </button>
        </div>
        <Rows
          rows={[
            ['Bank', '9PSB (sandbox)'],
            ['Account name', `Knock / ${me.name}`],
          ]}
        />
      </div>
      <div className="sandbox-box">
      <b>Sandbox</b>
      <span>No real transfer can reach this account yet. Pretend a transfer came in:</span>
      <Field label="Simulate an incoming transfer (₦)">
        <input inputMode="decimal" value={amt} onChange={(e) => setAmt(fmtInput(e.target.value))} placeholder="50,000" />
      </Field>
      <Button
        kind="secondary"
        onClick={() => {
          try {
            simulateDeposit(parseAmount(amt));
            reset();
          } catch (e) {
            toast(friendly(e));
          }
        }}
      >
        Simulate transfer
      </Button>
      </div>
    </Screen>
  );
}

export function Withdraw({ me }: { me: User }) {
  const [bank, setBank] = useState('058');
  const [acct, setAcct] = useState('');
  const [amt, setAmt] = useState('');
  const [err, setErr] = useState('');
  const [pin, setPin] = useState(false);
  const canWithdraw = tierRules[me.tier]?.canWithdraw;
  const amount = parseAmount(amt);
  const { assessment, checking, run } = useWithdrawalCheck();
  const next = async () => {
    setErr('');
    if (me.frozenAt) return setErr('Your account is frozen. Unfreeze it in Me > Security to send money.');
    if (!/^\d{10}$/.test(acct)) return setErr('Account numbers are 10 digits.');
    if (!(amount > 0)) return setErr('Enter an amount.');
    if (amount > me.balance) return setErr(`Not enough balance. You have ${naira(me.balance)}.`);
    const r = await run(() => assessWithdrawal('withdrawal', amount, 0, { type: 'bank', bank, account: acct }, { frozen: !!me.frozenAt, whitelistOnly: !!me.whitelistOnly }));
    if (r.action === 'block') return setErr(r.message ?? 'This withdrawal is not allowed.');
    setPin(true);
  };
  return (
    <Screen title="Withdraw" footer={canWithdraw && <Button onClick={next} disabled={checking}>{checking ? 'Checking…' : 'Continue'}</Button>}>
      {!canWithdraw ? (
        <>
          <Empty icon="shield" title="Verify to withdraw" body="Withdrawals open at Tier 2. Verify your BVN and NIN, it takes a minute." />
          <Button onClick={() => replace('verify')}>Verify now</Button>
        </>
      ) : (
        <>
          <p className="muted">Balance: {naira(me.balance)}</p>
          <Field label="Bank">
            <select value={bank} onChange={(e) => setBank(e.target.value)}>
              {banks.map(([c, n]) => (
                <option key={c} value={c}>
                  {n}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Account number" hint={acct.length === 10 ? `${me.name.toUpperCase()} (sandbox name check)` : undefined}>
            <input inputMode="numeric" maxLength={10} value={acct} onChange={(e) => setAcct(e.target.value.replace(/\D/g, ''))} placeholder="0123456789" />
          </Field>
          <Field label="Amount (₦)">
            <input inputMode="decimal" value={amt} onChange={(e) => setAmt(fmtInput(e.target.value))} placeholder="0.00" />
          </Field>
          {err && <p className="form-err">{err}</p>}
        </>
      )}
      <ReviewSheet
        open={pin}
        onClose={() => setPin(false)}
        amount={naira(amount)}
        rows={[
          ['To', `${resolveAccountName(bank, acct) || me.name.toUpperCase()} (sandbox name check)`],
          ['Bank', bankName(bank)],
          ['Account number', acct],
          ['Fee', naira(0)],
          ['Arrives', 'Usually within minutes'],
        ]}
        hold={holdNote(assessment)}
        onOk={() => {
          setPin(false);
          try {
            const tx = withdraw(bank, acct, amount, assessment ?? undefined);
            if (tx.hold) done('Withdrawal on hold', `${naira(amount)} is set aside while we run a quick security check. We'll let you know.`, tx.id);
            else done('Withdrawal sent', `${naira(amount)} is on its way to ${bankName(bank)}.`, tx.id);
          } catch (e) {
            setErr(friendly(e));
          }
        }}
      />
    </Screen>
  );
}

/** Shows the success screen in place of the form, so Back returns to where the flow started. */
export function done(title: string, body: string, txId?: string) {
  replace('done', { title, body, ...(txId ? { tx: txId } : {}) });
}

export function Done({ params }: { params: Record<string, string> }) {
  return (
    <div className="done">
      <div className="done-burst">
        <Confetti />
        <span className="done-ic">
          <Icon name="check" size={44} stroke={2.6} />
        </span>
      </div>
      <h1>{params.title}</h1>
      <p>{params.body}</p>
      <div className="grow" />
      {params.tx && (
        <Button
          kind="secondary"
          onClick={() => {
            replace('tx', { id: params.tx });
          }}
        >
          View receipt
        </Button>
      )}
      <Button onClick={goHome}>Back to home</Button>
    </div>
  );
}

export function TxDetail({ me, id }: { me: User; id: string }) {
  const t = me.txs.find((x) => x.id === id);
  if (!t) return <Screen title="Transaction">Not found.</Screen>;
  const share = () => void shareReceiptImage(t, txAmount(t), txStatus(t));
  return (
    <Screen
      title="Receipt"
      action={
        <button className="iconbtn" onClick={share} aria-label="Share">
          <Icon name="share" />
        </button>
      }
    >
      <div className="receipt">
        <span className={`st st-${t.status}`}>{txStatus(t)}</span>
        <div className="receipt-amt">{txAmount(t)}</div>
        <p>{t.title}</p>
        <DepositSteps tx={t} />
        <Rows
          rows={[
            ...t.details,
            ['Date', new Date(t.at).toLocaleString('en-NG')],
            [
              'Reference',
              <span className="refcell" onClick={() => copy(t.ref, 'Reference copied')}>
                {t.ref} <Icon name="copy" size={14} />
              </span>,
            ],
            [
              'Transaction ID',
              <span className="refcell mono" onClick={() => copy(t.id, 'Transaction ID copied')}>
                {t.id} <Icon name="copy" size={14} />
              </span>,
            ],
          ]}
        />
        <OnChainBox t={t} />
      </div>
      {t.hold && t.status === 'pending' ? (
        <>
          <Banner>
            <b>On hold for a security check.</b> The money is set aside, not sent. We usually finish within a few hours and let you know.
            {t.holdRules?.length ? (
              <ul className="hold-why">
                {t.holdRules.map((r) => (
                  <li key={r}>{ruleText[r] ?? r}</li>
                ))}
              </ul>
            ) : null}
          </Banner>
          <Button
            kind="danger"
            onClick={() =>
              cancelHeld(t.id).then(
                () => toast('Cancelled. The money is back in your balance.'),
                (e) => toast((e as Error).message),
              )
            }
          >
            Cancel and return the money
          </Button>
        </>
      ) : (
        t.status === 'pending' && <Banner>{t.deposit?.state === 'REQUIRES_REVIEW' ? 'This deposit is on review. We credit it once the check clears and let you know.' : "We'll notify you the moment this completes."}</Banner>
      )}
      {t.cancelled && <Banner>You cancelled this payment. The money went back to your balance.</Banner>}
      <Button kind="secondary" onClick={share}>
        <Icon name="share" size={18} /> Share receipt
      </Button>
      <Button kind="secondary" onClick={() => void shareReceiptImage(t, txAmount(t), txStatus(t), true)}>
        <Icon name="download" size={18} /> Download receipt
      </Button>
      <Button kind="ghost" onClick={() => push('support')}>
        Report a problem
      </Button>
    </Screen>
  );
}

/** Blockchain details for USDT / USDC deposits and sends: network, hash, confirmations. */
function OnChainBox({ t }: { t: Tx }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (t.status !== 'pending') return;
    const i = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(i);
  }, [t.status]);
  const c = t.onchain;
  if (!c) return null;
  const st = t.deposit?.state;
  const end = t.deposit?.plan[t.deposit.plan.length - 1]?.[1] ?? t.at;
  const conf =
    t.kind === 'usd_send'
      ? t.status === 'completed'
        ? c.required
        : 0
      : st === 'COMPLETED' || st === 'REQUIRES_REVIEW'
        ? c.required
        : st === 'FAILED'
          ? 0
          : Math.min(c.required - 1, Math.floor(((now - t.at) / Math.max(1, end - t.at)) * c.required));
  const link = explorerUrl(c);
  return (
    <div className="chain-box">
      <h3>On the blockchain{c.sandbox ? ' (sandbox)' : ''}</h3>
      <Rows
        rows={[
          ['Network', `${c.asset} on ${c.network}`],
          [
            'Transaction hash',
            <span className="refcell mono" onClick={() => copy(c.hash, 'Hash copied')}>
              {c.hash.slice(0, 12)}…{c.hash.slice(-8)} <Icon name="copy" size={14} />
            </span>,
          ],
          ...(c.from ? ([['From', <span className="mono">{c.from.slice(0, 10)}…{c.from.slice(-6)}</span>]] as [string, React.ReactNode][]) : []),
          ...(c.to ? ([['To', <span className="mono">{c.to.slice(0, 10)}…{c.to.slice(-6)}</span>]] as [string, React.ReactNode][]) : []),
          ['Confirmations', `${conf} of ${c.required}${conf >= c.required ? ' · confirmed' : ''}`],
        ]}
      />
      <div className="conf-bar" aria-hidden>
        <i style={{ width: `${(conf / c.required) * 100}%` }} />
      </div>
      {link ? (
        <a className="link-btn" href={link} target="_blank" rel="noreferrer">
          View on block explorer
        </a>
      ) : (
        <p className="tiny">Sandbox hash for testing. Real deposits show a link to the block explorer.</p>
      )}
    </div>
  );
}

export function Verify({ me }: { me: User }) {
  const [bvn, setBvn] = useState('');
  const [nin, setNin] = useState('');
  const [err, setErr] = useState('');
  const [started, setStarted] = useState(false);
  if (me.tier < 2 && !started)
    return (
      <Screen title="KYC verification" footer={<Button onClick={() => setStarted(true)}>Start verification</Button>}>
        <div className="kyc-hero">
          <span className="done-ic">
            <Icon name="shield" size={40} />
          </span>
          <h1>Verify your identity</h1>
          <p className="muted">A quick check keeps your account secure and meets CBN rules.</p>
        </div>
        <div className="benefits">
          {(
            [
              ['trend', 'Higher limits', 'Up to ₦10,000,000 a day for trades, bills and transfers.'],
              ['arrowUpRight', 'Withdraw to any bank', 'Send your Naira to any Nigerian bank account.'],
              ['shield', 'Bank-grade security', 'Your details are checked with our licensed partners. We keep only the last 4 digits.'],
            ] as const
          ).map(([i, t, b]) => (
            <div key={t} className="benefit">
              <Icon name={i} className="green" />
              <div>
                <b>{t}</b>
                <p>{b}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="steps">
          <div className="step">
            <span>1</span>
            <div>
              <b>Enter your BVN</b>
              <p>Dial *565*0# on the phone linked to your bank to get it.</p>
            </div>
          </div>
          <div className="step">
            <span>2</span>
            <div>
              <b>Enter your NIN</b>
              <p>The 11-digit number on your NIN slip or the NIMC app.</p>
            </div>
          </div>
        </div>
      </Screen>
    );
  if (me.tier >= 2)
    return (
      <Screen title="Verification">
        <Empty icon="shield" title={`You're on Tier ${me.tier}`} body={me.tier >= 3 ? 'Your identity and address are verified. You have the highest limits.' : 'Your identity is verified. Withdrawals and higher limits are unlocked.'} />
        {me.tier < 3 &&
          (me.kyc3?.status === 'review' ? (
            <Banner>We're checking your proof of address. We'll let you know when Tier 3 is on.</Banner>
          ) : (
            <Button onClick={() => push('tier3')}>Upgrade to Tier 3</Button>
          ))}
        <TierTable tier={me.tier} />
      </Screen>
    );
  return (
    <Screen
      title="Verify your identity"
      footer={
        <Button
          onClick={async () => {
            try {
              await verifyIdentity(bvn, nin);
              done('You are verified', 'Tier 2 is on. Withdrawals, USD and EUR accounts and higher limits are unlocked.');
            } catch (e) {
              setErr(friendly(e));
            }
          }}
        >
          Verify
        </Button>
      }
    >
      <p className="muted">Nigerian law requires us to confirm who you are before you withdraw. We only keep the last 4 digits.</p>
      <Field label="BVN" hint="Dial *565*0# to get your BVN">
        <input inputMode="numeric" maxLength={11} value={bvn} onChange={(e) => setBvn(e.target.value.replace(/\D/g, ''))} />
      </Field>
      <Field label="NIN">
        <input inputMode="numeric" maxLength={11} value={nin} onChange={(e) => setNin(e.target.value.replace(/\D/g, ''))} />
      </Field>
      {err && <p className="form-err">{err}</p>}
      <Banner>Sandbox: any 11 digits pass. In production this checks with the KYC partner.</Banner>
      <TierTable tier={me.tier} />
    </Screen>
  );
}

function TierTable({ tier }: { tier: number }) {
  return (
    <div className="list-card">
      {tierRules.slice(1).map((r) => (
        <div key={r.tier} className={`list-item static${r.tier === tier ? ' current' : ''}`}>
          <span className="li-main">
            <b>
              Tier {r.tier} · {r.name}
            </b>
            <small>
              Daily limit {naira(r.daily, 0)} · {r.canWithdraw ? 'Withdrawals on' : 'No withdrawals'}
            </small>
          </span>
          {r.tier <= tier && <Icon name="check" className="green" />}
        </div>
      ))}
    </div>
  );
}

export function Notifications({ me }: { me: User }) {
  useEffect(() => {
    if (me.notices.some((n) => !n.read)) markNoticesRead();
  }, [me.notices]);
  return (
    <Screen title="Notifications">
      {me.notices.length === 0 ? (
        <Empty icon="bell" title="All caught up" body="Payments, trades and account alerts show up here." />
      ) : (
        <div className="list-card">
          {me.notices.map((n) => (
            <div key={n.id} className="list-item static">
              <span className="li-ic">
                <Icon name="bell" size={20} />
              </span>
              <span className="li-main">
                <b>{n.title}</b>
                <small>{n.body}</small>
              </span>
            </div>
          ))}
        </div>
      )}
    </Screen>
  );
}

export function Profile({ me }: { me: User }) {
  return (
    <Screen title="Profile">
      <div className="profile-head">
        <Avatar name={me.name} size={72} />
        <b>{me.name}</b>
        <small>
          Tier {me.tier} · {tierRules[me.tier]?.name}
        </small>
      </div>
      <Rows
        rows={[
          ['Email', me.email],
          ['Phone', me.phone],
          ['Account number', `${me.accountNumber} · 9PSB`],
          ['Member since', new Date(me.createdAt).toLocaleDateString('en-NG', { month: 'long', year: 'numeric' })],
        ]}
      />
      {me.tier < 2 && <Button onClick={() => push('verify')}>Verify identity</Button>}
    </Screen>
  );
}

export function Support() {
  return (
    <Screen title="Help & support">
      <div className="list-card">
        {(
          [
            ['chat', 'Chat with support', 'Chat us directly on WhatsApp', () => window.open(WHATSAPP, '_blank', 'noopener')],
            ['phone', 'Call us (UK)', SUPPORT_PHONE, () => (window.location.href = SUPPORT_TEL)],
            ['help', 'Why can’t I withdraw?', 'Withdrawals open at Tier 2 after BVN and NIN checks.', () => push('verify')],
            ['help', 'Is my money safe?', 'Naira is held with our banking partner, 9PSB. Dollars are held as USDT and USDC with our stablecoin partner.', null],
            ['help', 'Why is my deposit on review?', 'Some deposits need a quick check before we credit them. We notify you when it clears.', null],
          ] as [string, string, string, (() => void) | null][]
        ).map(([i, t, s, fn]) => (
          <button key={t} className="list-item" onClick={() => (fn ? fn() : toast(s))}>
            <span className="li-ic">
              <Icon name={i} size={20} />
            </span>
            <span className="li-main">
              <b>{t}</b>
              <small>{s}</small>
            </span>
          </button>
        ))}
      </div>
      <h2 className="sec">Legal</h2>
      <div className="list-card">
        {(
          [
            ['/privacy', 'Privacy Policy'],
            ['/terms', 'Terms of Service'],
            ['/risk', 'Risk Disclosure'],
            ['/cookies', 'Cookie Policy'],
          ] as const
        ).map(([href, label]) => (
          <a key={href} className="list-item" href={href}>
            <span className="li-main">
              <b>{label}</b>
            </span>
            <Icon name="chevron" size={18} />
          </a>
        ))}
      </div>
    </Screen>
  );
}

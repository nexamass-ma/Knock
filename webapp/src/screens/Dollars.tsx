import { friendly } from '../lib/errors';
// Dollar balance (USDT/USDC held for the customer), powered by Daya in production.
// Screens follow the PR #8 flows: locked-rate quote preview, Daya's exact response
// amount for bank-transfer buys, a countdown on every rate and transfer window, and
// deposits that move through received, processing, completed, on review or failed.
import { useEffect, useState } from 'react';
import { banks, bankName, tierRules } from '../lib/catalog';
import { useCountUp } from '../lib/feel';
import { buyRate, knockRates, sellRate, useRates, rateLabel, refreshRates } from '../lib/rates';
import { push, replace } from '../lib/nav';
import {
  buyDollars,
  cancelOnramp,
  createOnramp,
  DepositState,
  dollarQuote,
  naira,
  openForeignAccount,
  Quote,
  receiveAddress,
  Scenario,
  sellDollars,
  setAutoNaira,
  simulateForeignPayment,
  simulateOnrampPayment,
  simulateStableDeposit,
  stableChains,
  Tx,
  usd,
  User,
} from '../lib/store';
import { Banner, Button, Chips, CoinBadge, Qr, tone, copy, Empty, Field, fmtInput, parseAmount, PinSheet, ReviewSheet, Rows, Screen, toast } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { done } from './Money';
import { assessWithdrawal } from '../lib/security';
import { holdNote, useWithdrawalCheck } from './SecurityCenter';
import { TxList } from './Tabs';

const useNow = (ms = 1000) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
};

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// ---------------------------------------------------------------------------

/** Where the dollar rate comes from and when it last updated. Tap to refresh. */
export function RateSource() {
  const r = useRates();
  const k = knockRates();
  return (
    <button className={'rate-src' + (r.loading ? ' spin' : '') + (k.live && !k.stale ? ' live' : '')} onClick={() => refreshRates()} aria-label="Refresh rate">
      <i />
      <span>
        {rateLabel(r)}
        {k.live && <> · Knock price is market ±1% (sandbox)</>}
      </span>
      <Icon name="refresh" size={14} />
    </button>
  );
}

export function DollarsTab({ me }: { me: User }) {
  useRates();
  const shown = useCountUp(me.usd);
  const txs = me.txs.filter((t) => t.usd !== undefined || t.kind.startsWith('usd_'));
  return (
    <div className="tab">
      <h1 className="tab-title">Dollars</h1>
      <section className="usd-card">
        <i className="bal-glow" aria-hidden="true" />
        <span>Dollar balance</span>
        <div className="bal">{me.hideBalance ? '$ •••••' : usd(shown)}</div>
        <small>
          Held as USDT and USDC · ≈ {naira(me.usd * sellRate(), 0)}
        </small>
        <div className="bal-actions">
          <button className="ba-main" onClick={() => push('buyDollars')}>
            <Icon name="plus" size={18} /> Buy
          </button>
          <button className="ba-alt" onClick={() => push('sellDollars')}>
            <Icon name="arrowUpRight" size={18} /> Sell
          </button>
        </div>
      </section>

      <div className="list-card">
        {(
          [
            ['bank', 'Bank transfer', 'Pay into a one-time account, get dollars', 'buyTransfer'],
            ['download', 'Receive', 'USDT or USDC from any wallet', 'receive'],
            ['globe', 'USD & EUR', me.tier >= 2 ? 'Get paid from abroad' : 'For verified customers', 'foreign'],
            ['arrowUpRight', 'Cash out', 'Sell and send Naira to your bank', 'cashout'],
            ['send', 'Send USDT / USDC', 'To a wallet you saved in Security', 'sendCrypto'],
          ] as const
        ).map(([i, t, s, r]) => (
          <button key={t} className="list-item" onClick={() => push(r)}>
            <span className={`li-ic ${tone(i)}`}>
              <Icon name={i} />
            </span>
            <span className="li-main">
              <b>{t}</b>
              <small>{s}</small>
            </span>
            <Icon name="chevron" size={18} />
          </button>
        ))}
      </div>

      <OpenOnramps me={me} />

      <div className="rate-line">
        <span>Today</span>
        <b>Buy {naira(buyRate())}</b>
        <b>Sell {naira(sellRate())}</b>
        <span>per $1</span>
      </div>
      <RateSource />

      <h2 className="sec">Dollar activity</h2>
      {txs.length === 0 ? <Empty icon="dollar" title="No dollar activity yet" body="Buy dollars or receive USDT and USDC, and it shows up here." /> : <TxList txs={txs.slice(0, 8)} hide={me.hideBalance} />}
    </div>
  );
}

function OpenOnramps({ me }: { me: User }) {
  const now = useNow();
  const open = me.onramps.filter((o) => o.status === 'ACTIVE' && o.expiresAt > now);
  if (!open.length) return null;
  return (
    <div className="list-card">
      {open.map((o) => (
        <button key={o.id} className="list-item" onClick={() => push('buyTransfer', { id: o.id })}>
          <span className="li-ic warn">
            <Icon name="clock" />
          </span>
          <span className="li-main">
            <b>Waiting for your transfer</b>
            <small>
              {naira(o.payNgn)} · closes in {clock(o.expiresAt - now)}
            </small>
          </span>
          <Icon name="chevron" size={18} />
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Locked-rate quote

function useQuote(side: 'buy' | 'sell', amount: number) {
  const [q, setQ] = useState<Quote | null>(null);
  const now = useNow(250);
  useEffect(() => {
    if (!(amount > 0)) return setQ(null);
    const t = setTimeout(() => setQ(dollarQuote(side, amount)), 250);
    return () => clearTimeout(t);
  }, [side, amount]);
  const left = q ? q.expiresAt - now : 0;
  return { q, left, expired: !!q && left <= 0, refresh: () => setQ(dollarQuote(side, amount)) };
}

function QuoteBox({ side, quote, left, expired, refresh, to }: { side: 'buy' | 'sell'; quote: Quote | null; left: number; expired: boolean; refresh: () => void; to?: string }) {
  if (!quote) return <p className="tiny">Enter an amount to see the rate.</p>;
  return (
    <div className={`quote${expired ? ' quote-expired' : ''}`}>
      <Rows
        rows={[
          ['Rate', `${naira(quote.rate)} per $1`],
          ['You pay', side === 'buy' ? naira(quote.ngn) : usd(quote.usd)],
          ['Fee', naira(quote.fee)],
          ['You get', <span className="green">{side === 'buy' ? usd(quote.usd) : naira(quote.ngn)}</span>],
          ...(to ? ([['Paid to', to]] as [string, string][]) : []),
        ]}
      />
      <div className="lock">
        {expired ? (
          <>
            <span>This rate has expired.</span>
            <button onClick={refresh}>Get new rate</button>
          </>
        ) : (
          <>
            <Icon name="clock" size={14} />
            <span>Rate locked for {clock(left)}</span>
          </>
        )}
      </div>
    </div>
  );
}

export function BuyDollars({ me }: { me: User }) {
  const [amt, setAmt] = useState('');
  const [pin, setPin] = useState(false);
  const [err, setErr] = useState('');
  const ngn = parseAmount(amt);
  const { q, left, expired, refresh } = useQuote('buy', ngn);
  const next = () => {
    setErr('');
    if (!(ngn >= 1000)) return setErr('The minimum is ₦1,000.');
    if (ngn > me.balance) return setErr(`Not enough Naira. You have ${naira(me.balance)}. Add money first, or buy by bank transfer.`);
    if (!q || expired) return setErr('Get a new rate first.');
    setPin(true);
  };
  return (
    <Screen title="Buy" footer={<Button onClick={next}>{q && !expired ? `Buy ${usd(q.usd)}` : 'Buy'}</Button>}>
      <Field label="You pay (₦)" hint={`From your Naira balance: ${naira(me.balance)}`}>
        <input inputMode="decimal" value={amt} onChange={(e) => setAmt(fmtInput(e.target.value))} placeholder="50,000" autoFocus />
      </Field>
      <QuoteBox side="buy" quote={q} left={left} expired={expired} refresh={refresh} />
      {err && <p className="form-err">{err}</p>}
      <button className="link-row" onClick={() => replace('buyTransfer')}>
        No Naira balance? Buy by bank transfer <Icon name="chevron" size={16} />
      </button>
      <PinSheet
        open={pin}
        onClose={() => setPin(false)}
        summary={
          q && (
            <>
              Pay <b>{naira(q.ngn)}</b> for <b>{usd(q.usd)}</b>
            </>
          )
        }
        onOk={() => {
          setPin(false);
          try {
            const tx = buyDollars(q!);
            done('Dollars bought', `${usd(tx.usd ?? 0)} is in your dollar balance.`, tx.id);
          } catch (e) {
            setErr(friendly(e));
          }
        }}
      />
    </Screen>
  );
}

export function SellDollars({ me, cashout }: { me: User; cashout?: boolean }) {
  const [amt, setAmt] = useState('');
  const [bank, setBank] = useState('058');
  const [acct, setAcct] = useState('');
  const [pin, setPin] = useState(false);
  const [err, setErr] = useState('');
  const amount = Number(amt.replace(/[^\d.]/g, '')) || 0;
  const { q, left, expired, refresh } = useQuote('sell', amount);
  const verified = !!tierRules[me.tier]?.canWithdraw;
  const { assessment, checking, run } = useWithdrawalCheck();
  const next = async () => {
    setErr('');
    if (me.frozenAt) return setErr('Your account is frozen. Unfreeze it in Me > Security to send money.');
    if (!(amount >= 1)) return setErr('The minimum is $1.');
    if (amount > me.usd + 1e-9) return setErr(`Not enough dollars. You have ${usd(me.usd)}.`);
    if (cashout && !/^\d{10}$/.test(acct)) return setErr('Account numbers are 10 digits.');
    if (!q || expired) return setErr('Get a new rate first.');
    if (cashout) {
      const r = await run(() => assessWithdrawal('usd_cashout', 0, amount, { type: 'bank', bank, account: acct }, { frozen: !!me.frozenAt, whitelistOnly: !!me.whitelistOnly }));
      if (r.action === 'block') return setErr(r.message ?? 'This cash-out is not allowed.');
    }
    setPin(true);
  };
  if (cashout && !verified)
    return (
      <Screen title="Cash out to a bank">
        <Empty icon="shield" title="Verify to cash out" body="Bank cash-outs open at Tier 2. Verify your BVN and NIN, it takes a minute." />
        <Button onClick={() => replace('verify')}>Verify now</Button>
      </Screen>
    );
  return (
    <Screen title={cashout ? 'Cash out' : 'Sell'} footer={<Button onClick={next} disabled={checking}>{checking ? 'Checking…' : q && !expired ? `Sell for ${naira(q.ngn)}` : 'Sell'}</Button>}>
      <Field label="You sell ($)" hint={`Dollar balance: ${usd(me.usd)}`}>
        <div className="prefix">
          <input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ''))} placeholder="100.00" autoFocus />
          <button className="max" onClick={() => setAmt(String(me.usd))}>
            MAX
          </button>
        </div>
      </Field>
      {cashout && (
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
          <Field label="Account number" hint={acct.length === 10 ? `${me.name.toUpperCase()} (sandbox name check)` : undefined}>
            <input inputMode="numeric" maxLength={10} value={acct} onChange={(e) => setAcct(e.target.value.replace(/\D/g, ''))} placeholder="0123456789" />
          </Field>
        </>
      )}
      <QuoteBox side="sell" quote={q} left={left} expired={expired} refresh={refresh} to={cashout ? (acct.length === 10 ? `${bankName(bank)} · ${acct}` : bankName(bank)) : 'Your Naira balance'} />
      {err && <p className="form-err">{err}</p>}
      <p className="tiny">Sandbox. How sold dollars reach Naira in production is still being finalised with our partners.</p>
      {(() => {
        const ok = () => {
          setPin(false);
          try {
            const tx = sellDollars(q!, cashout ? { bank, account: acct } : undefined, assessment ?? undefined);
            if (tx.hold) done('Cash-out on hold', `${naira(q!.ngn)} is set aside while we run a quick security check. We'll let you know.`, tx.id);
            else done(cashout ? 'Cash-out sent' : 'Dollars sold', cashout ? `${naira(q!.ngn)} is on its way to ${bankName(bank)}.` : `${naira(tx.amount)} is in your Naira balance.`, tx.id);
          } catch (e) {
            setErr(friendly(e));
          }
        };
        return cashout && q ? (
          <ReviewSheet
            open={pin}
            onClose={() => setPin(false)}
            amount={naira(q.ngn)}
            rows={[
              ['You sell', usd(q.usd)],
              ['Rate', `${naira(q.rate)} per $1`],
              ['To', `${me.name.toUpperCase()} (sandbox name check)`],
              ['Bank', bankName(bank)],
              ['Account number', acct],
              ['Arrives', 'Usually within minutes'],
            ]}
            hold={holdNote(assessment)}
            onOk={ok}
          />
        ) : (
          <PinSheet
            open={pin}
            onClose={() => setPin(false)}
            summary={
              q && (
                <>
                  Sell <b>{usd(q.usd)}</b> for <b>{naira(q.ngn)}</b>
                </>
              )
            }
            onOk={ok}
          />
        );
      })()}
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// Buy by bank transfer: a temporary Naira account with a fresh rate

const scenarios: Scenario[] = ['COMPLETED', 'REQUIRES_REVIEW', 'FAILED'];
const scenarioLabel: Record<Scenario, string> = { COMPLETED: 'Completes', REQUIRES_REVIEW: 'Needs review', FAILED: 'Fails' };

export function BuyByTransfer({ me, id }: { me: User; id?: string }) {
  const [amt, setAmt] = useState('');
  const [asset, setAsset] = useState<'USDT' | 'USDC'>('USDT');
  const [err, setErr] = useState('');
  const [scenario, setScenario] = useState<Scenario>('COMPLETED');
  const now = useNow();
  const o = id ? me.onramps.find((x) => x.id === id) : undefined;
  const ngn = parseAmount(amt);

  if (!o) {
    return (
      <Screen
        title="Buy by bank transfer"
        footer={
          <Button
            onClick={() => {
              setErr('');
              try {
                const n = createOnramp(ngn, asset);
                replace('buyTransfer', { id: n.id });
              } catch (e) {
                setErr(friendly(e));
              }
            }}
          >
            Get account details
          </Button>
        }
      >
        <p className="muted">We give you a one-time account number. Transfer the exact amount from any bank and your dollars arrive once it clears.</p>
        <Chips options={['USDT', 'USDC'] as ('USDT' | 'USDC')[]} value={asset} onChange={setAsset} />
        <Field label="Amount (₦)" hint="₦5,000 to ₦5,000,000">
          <input inputMode="decimal" value={amt} onChange={(e) => setAmt(fmtInput(e.target.value))} placeholder="100,000" autoFocus />
        </Field>
        {ngn > 0 && (
          <div className="quote">
            <Rows
              rows={[
                ['Rate', `${naira(buyRate())} per $1`],
                ['You get about', <span className="green">{usd(Math.floor((ngn / buyRate()) * 100) / 100)}</span>],
              ]}
            />
            <p className="tiny">The exact amount to send, including the bank collection charge, shows on the next screen.</p>
          </div>
        )}
        {err && <p className="form-err">{err}</p>}
      </Screen>
    );
  }

  const left = o.expiresAt - now;
  const active = o.status === 'ACTIVE' && left > 0;
  const tx = o.txId ? me.txs.find((t) => t.id === o.txId) : undefined;
  return (
    <Screen title="Buy by bank transfer">
      {active ? (
        <>
          <div className="acct-card">
            <small>Send exactly</small>
            <div className="acct-num">
              <b>{naira(o.payNgn)}</b>
              <button className="iconbtn" onClick={() => copy(String(o.payNgn), 'Amount copied')} aria-label="Copy amount">
                <Icon name="copy" />
              </button>
            </div>
            <small>To this account</small>
            <div className="acct-num">
              <b>{o.accountNumber}</b>
              <button className="iconbtn" onClick={() => copy(o.accountNumber, 'Account number copied')} aria-label="Copy account number">
                <Icon name="copy" />
              </button>
            </div>
            <Rows
              rows={[
                ['Bank', o.bank],
                ['Account name', o.accountName],
                ['Includes collection charge', naira(o.payNgn - o.requestNgn)],
                ['You get', <span className="green">{`${usd(o.usd)} in ${o.asset}`}</span>],
              ]}
            />
          </div>
          <div className="lock big">
            <Icon name="clock" size={16} />
            <span>This account closes in {clock(left)}. Send the exact amount in one transfer.</span>
          </div>
          <div className="sandbox-box">
            <b>Sandbox</b>
            <span>Pretend you made the transfer. Pick what happens next:</span>
            <Chips options={scenarios} value={scenario} onChange={setScenario} render={(s) => scenarioLabel[s]} />
            <Button
              kind="secondary"
              onClick={() => {
                try {
                  simulateOnrampPayment(o.id, scenario);
                  toast('Transfer received');
                } catch (e) {
                  toast(friendly(e));
                }
              }}
            >
              Simulate transfer of {naira(o.payNgn)}
            </Button>
          </div>
          <Button kind="ghost" onClick={() => (cancelOnramp(o.id), history.back())}>
            Cancel this buy
          </Button>
        </>
      ) : tx ? (
        <DepositProgress tx={tx} />
      ) : (
        <>
          <Empty icon="clock" title="This account has closed" body="Transfers to it will be returned to the sender. Start a new buy to get a fresh rate and account." />
          <Button onClick={() => replace('buyTransfer')}>Start a new buy</Button>
        </>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// Deposit status

const steps: [DepositState, string][] = [
  ['RECEIVED', 'Received'],
  ['PROCESSING', 'Processing'],
  ['COMPLETED', 'Completed'],
];

export const depositLabel: Record<DepositState, string> = {
  RECEIVED: 'Received',
  PROCESSING: 'Processing',
  REQUIRES_REVIEW: 'On review',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
};

export function DepositSteps({ tx }: { tx: Tx }) {
  if (!tx.deposit) return null;
  const st = tx.deposit.state;
  const end = st === 'REQUIRES_REVIEW' || st === 'FAILED';
  const list: [DepositState, string][] = end ? [steps[0], steps[1], [st, depositLabel[st]]] : steps;
  const idx = list.findIndex(([s]) => s === st);
  return (
    <ol className="steps">
      {list.map(([s, label], i) => (
        <li key={s} className={i < idx ? 'done' : i === idx ? (s === 'FAILED' ? 'bad' : s === 'REQUIRES_REVIEW' ? 'hold' : s === 'COMPLETED' ? 'done' : 'now') : ''}>
          <i />
          <span>{label}</span>
        </li>
      ))}
    </ol>
  );
}

function DepositProgress({ tx }: { tx: Tx }) {
  const st = tx.deposit?.state;
  return (
    <div className="progress-box">
      <DepositSteps tx={tx} />
      <p className="muted">
        {st === 'COMPLETED'
          ? `${usd(tx.usd ?? 0)} is in your dollar balance.`
          : st === 'FAILED'
            ? 'This deposit failed, so nothing was credited. Contact support if money left your bank.'
            : st === 'REQUIRES_REVIEW'
              ? 'We are checking this deposit. It is credited once the check clears, and we will let you know.'
              : 'Your transfer arrived. We credit your dollars as soon as it clears.'}
      </p>
      <Button kind="secondary" onClick={() => push('tx', { id: tx.id })}>
        View receipt
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Receive USDT / USDC

export function Receive({ me }: { me: User }) {
  const [asset, setAsset] = useState<'USDT' | 'USDC'>('USDT');
  const [chain, setChain] = useState(stableChains.USDT[0]);
  const [sim, setSim] = useState('');
  const [scenario, setScenario] = useState<Scenario>('COMPLETED');
  const addr = receiveAddress(asset, chain);
  const pick = (a: 'USDT' | 'USDC') => {
    setAsset(a);
    setChain(stableChains[a][0]);
  };
  const latest = me.txs.find((t) => t.kind === 'usd_deposit');
  return (
    <Screen title="Receive">
      <Chips
        options={['USDT', 'USDC'] as ('USDT' | 'USDC')[]}
        value={asset}
        onChange={pick}
        render={(a) => (
          <span className="chip-coin">
            <CoinBadge symbol={a} /> {a}
          </span>
        )}
      />
      <Field label="Network">
        <select value={chain} onChange={(e) => setChain(e.target.value)}>
          {stableChains[asset].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </Field>
      <div className="addr-card addr-pop">
        <small>
          <CoinBadge symbol={asset} size={18} /> Your permanent {asset} address on {chain}
        </small>
        <Qr text={addr} />
        <code>{addr}</code>
        <Button kind="secondary" small onClick={() => copy(addr, 'Address copied')}>
          <Icon name="copy" size={16} /> Copy address
        </Button>
      </div>
      <Banner tone="warn">
        Only send {asset} on {chain}. Other coins or networks sent here can be lost.
      </Banner>
      <label className="toggle-row">
        <span>
          <b>Turn it into Naira on arrival</b>
          <small>{me.autoNaira ? `Converts at ${naira(sellRate())} per $1 into your Naira balance` : 'Off: it stays in your dollar balance'}</small>
        </span>
        <input type="checkbox" checked={me.autoNaira} onChange={(e) => setAutoNaira(e.target.checked)} />
      </label>
      {latest && (
        <button className="list-item" onClick={() => push('tx', { id: latest.id })}>
          <span className="li-main">
            <small>Latest deposit</small>
            <b>
              {latest.title} · {usd(latest.usd ?? 0)}
            </b>
          </span>
          <span className={`st st-${latest.status}`}>{latest.deposit ? depositLabel[latest.deposit.state] : latest.status}</span>
        </button>
      )}
      <div className="sandbox-box">
        <b>Sandbox</b>
        <span>Pretend someone sent {asset} to this address:</span>
        <Chips options={scenarios} value={scenario} onChange={setScenario} render={(s) => scenarioLabel[s]} />
        <div className="prefix">
          <input inputMode="decimal" value={sim} onChange={(e) => setSim(e.target.value.replace(/[^\d.]/g, ''))} placeholder="Amount in $, e.g. 250" />
          <button
            className="max"
            onClick={() => {
              try {
                simulateStableDeposit(asset, chain, Number(sim), scenario);
                toast(`${asset} deposit received. Processing…`);
                setSim('');
              } catch (e) {
                toast(friendly(e));
              }
            }}
          >
            Send
          </button>
        </div>
      </div>
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// USD and EUR receiving accounts

export function Foreign({ me }: { me: User }) {
  const [cur, setCur] = useState<'USD' | 'EUR'>('USD');
  const [sim, setSim] = useState('');
  const [err, setErr] = useState('');
  if (me.tier < 2)
    return (
      <Screen title="USD and EUR accounts">
        <Empty icon="globe" title="Get paid from abroad" body="Verified customers get their own USD and EUR account details. Payments land in your dollar balance. Verify your BVN and NIN to open yours." />
        <Button onClick={() => replace('verify')}>Verify now</Button>
      </Screen>
    );
  const acct = me.foreign[cur];
  return (
    <Screen title="USD and EUR accounts">
      <Chips options={['USD', 'EUR'] as ('USD' | 'EUR')[]} value={cur} onChange={setCur} render={(c) => (c === 'USD' ? 'US dollars' : 'Euros')} />
      {!acct ? (
        <>
          <Empty
            icon="globe"
            title={`Open your ${cur} account`}
            body={cur === 'USD' ? 'Receive ACH and wire payments from US employers, clients and platforms.' : 'Receive SEPA payments from clients and platforms in Europe. Euros convert to dollars on arrival.'}
          />
          {err && <p className="form-err">{err}</p>}
          <Button
            onClick={() => {
              try {
                openForeignAccount(cur);
              } catch (e) {
                setErr(friendly(e));
              }
            }}
          >
            Open {cur} account
          </Button>
        </>
      ) : (
        <>
          <div className="acct-card">
            <Rows
              rows={acct.rows.map(([k, v]) => [
                k,
                <span className="refcell" onClick={() => copy(v, `${k} copied`)}>
                  {v} <Icon name="copy" size={14} />
                </span>,
              ])}
            />
          </div>
          <p className="tiny">Payments arrive in your dollar balance{cur === 'EUR' ? ', converted from euros' : ''}. Sandbox details, not a real account.</p>
          <div className="sandbox-box">
            <b>Sandbox</b>
            <span>Pretend a client paid you in {cur}:</span>
            <div className="prefix">
              <input inputMode="decimal" value={sim} onChange={(e) => setSim(e.target.value.replace(/[^\d.]/g, ''))} placeholder="500" />
              <button
                className="max"
                onClick={() => {
                  try {
                    simulateForeignPayment(cur, Number(sim));
                    toast(`${cur} payment received. Processing…`);
                    setSim('');
                  } catch (e) {
                    toast(friendly(e));
                  }
                }}
              >
                Send
              </button>
            </div>
          </div>
        </>
      )}
    </Screen>
  );
}

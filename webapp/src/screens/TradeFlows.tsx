import { useState } from 'react';
import { friendly } from '../lib/errors';
import {
  bettingProviders,
  cableProviders,
  dataPlans,
  discos,
  networks,
} from '../lib/catalog';
import { buyRate, sellRate, useRates } from '../lib/rates';
import { RateSource } from './Dollars';
import { push } from '../lib/nav';
import {
  naira,
  payBill,
  User,
} from '../lib/store';
import { Button, Chips, Field, fmtInput, parseAmount, PinSheet, Screen } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { done } from './Money';

/** Runs a money action behind the PIN sheet and shows the error inline if it fails. */
function usePinAction() {
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState('');
  const run = (fn: () => void) => {
    setOpen(false);
    try {
      fn();
    } catch (e) {
      setErr(friendly(e));
    }
  };
  return { open, setOpen, err, setErr, run };
}


// ---------------------------------------------------------------------------

export function Rates() {
  useRates();
  return (
    <Screen title="Current rates">
      <div className="list-card">
        {(
          [
            ['USDT', 'Tether (USDT)'],
            ['USDC', 'USD Coin (USDC)'],
          ] as const
        ).map(([k, n]) => (
          <button key={k} className="list-item" onClick={() => push('buyDollars')}>
            <span className="li-ic">
              <Icon name="dollar" size={20} />
            </span>
            <span className="li-main">
              <b>{n}</b>
              <small>
                You buy at {naira(buyRate(k))} · You sell at {naira(sellRate(k))} per $1
              </small>
            </span>
            <Icon name="chevron" size={18} />
          </button>
        ))}
      </div>
      <RateSource />
    </Screen>
  );
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------

export function BillsHub() {
  const items: [string, string, string][] = [
    ['phone', 'Airtime', 'airtime'],
    ['wifi', 'Data', 'data'],
    ['bolt', 'Electricity', 'electricity'],
    ['tv', 'Cable TV', 'cable'],
    ['ball', 'Betting', 'betting'],
  ];
  return (
    <Screen title="Pay bills">
      <div className="qa-grid three">
        {items.map(([i, l, k], n) => (
          <button key={k} className="qa" onClick={() => push('bill', { kind: k })}>
            <span className={`qa-ic qa-${n % 2 ? 'o' : 'g'}`}>
              <Icon name={i} size={24} />
            </span>
            <span>{l}</span>
          </button>
        ))}
      </div>
    </Screen>
  );
}

type BillKind = 'airtime' | 'data' | 'electricity' | 'cable' | 'betting';
const billTitle: Record<BillKind, string> = { airtime: 'Airtime', data: 'Data', electricity: 'Power', cable: 'Cable TV', betting: 'Betting' };

export function Bill({ me, kind, preset }: { me: User; kind: BillKind; preset?: Record<string, string> }) {
  const providers = kind === 'airtime' || kind === 'data' ? networks : kind === 'electricity' ? discos : kind === 'cable' ? cableProviders : bettingProviders;
  const [prov, setProv] = useState(preset?.provider ?? providers[0].id);
  const [target, setTarget] = useState(preset?.target ?? (kind === 'airtime' || kind === 'data' ? me.phone : ''));
  const [amt, setAmt] = useState(preset?.amount ? fmtInput(preset.amount) : '');
  const provider = providers.find((x) => x.id === prov) ?? providers[0];
  const plans = kind === 'data' ? dataPlans : kind === 'cable' ? provider.plans ?? [] : [];
  const [planId, setPlan] = useState(preset?.plan ?? '');
  const plan = plans.find((x) => x.id === planId);
  const amount = plans.length ? plan?.price ?? 0 : parseAmount(amt);
  const p = usePinAction();
  const targetLabel = kind === 'electricity' ? 'Meter number' : kind === 'cable' ? 'Smartcard / IUC number' : kind === 'betting' ? 'Betting user ID' : 'Phone number';
  const next = () => {
    p.setErr('');
    if (plans.length && !plan) return p.setErr('Pick a plan.');
    if (!(amount > 0)) return p.setErr('Enter an amount.');
    if (amount > me.balance) return p.setErr(`Not enough balance. You have ${naira(me.balance)}.`);
    p.setOpen(true);
  };
  return (
    <Screen title={billTitle[kind]} footer={<Button onClick={next}>Pay {amount ? naira(amount, 0) : ''}</Button>}>
      <Field label={kind === 'electricity' ? 'Distribution company' : 'Provider'}>
        {providers.length <= 4 ? (
          <Chips options={providers.map((x) => x.id)} value={prov} onChange={(v) => (setProv(v), setPlan(''))} render={(v) => {
              const b = providers.find((x) => x.id === v)!;
              return (
                <span className="chip-brand">
                  {b.color && <i style={{ background: b.color, color: b.id === 'mtn' ? '#111' : '#fff' }}>{b.name[0]}</i>}
                  {b.name}
                </span>
              );
            }} />
        ) : (
          <select value={prov} onChange={(e) => setProv(e.target.value)}>
            {providers.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label={targetLabel}>
        <input inputMode={kind === 'betting' ? 'text' : 'numeric'} value={target} onChange={(e) => setTarget(e.target.value)} />
      </Field>
      {plans.length > 0 ? (
        <Field label="Plan">
          <div className="plans">
            {plans.map((x) => (
              <button key={x.id} className={`plan${x.id === planId ? ' on' : ''}`} onClick={() => setPlan(x.id)}>
                <b>{x.name}</b>
                {x.detail && <small>{x.detail}</small>}
                <span>{naira(x.price, 0)}</span>
              </button>
            ))}
          </div>
        </Field>
      ) : (
        <Field label="Amount (₦)" hint={`Balance ${naira(me.balance)}`}>
          <input inputMode="decimal" value={amt} onChange={(e) => setAmt(fmtInput(e.target.value))} placeholder={kind === 'electricity' ? '5,000' : '1,000'} />
        </Field>
      )}
      {kind === 'airtime' && (
        <div className="chips">
          {[100, 200, 500, 1000, 2000].map((v) => (
            <button key={v} className="chip" onClick={() => setAmt(fmtInput(String(v)))}>
              ₦{v.toLocaleString()}
            </button>
          ))}
        </div>
      )}
      {plan && (
        <div className="pick-summary">
          <small>You're buying</small>
          <b>
            {provider.name} {plan.name}
            {plan.detail ? ` · ${plan.detail}` : ''}
          </b>
          <span>
            for {target || 'this number'} · {naira(plan.price, 0)}
          </span>
        </div>
      )}
      {p.err && <p className="form-err">{p.err}</p>}
      <PinSheet
        open={p.open}
        onClose={() => p.setOpen(false)}
        summary={
          <>
            Pay <b>{naira(amount)}</b> · {provider.name} {plan ? plan.name : ''} · {target}
          </>
        }
        onOk={() =>
          p.run(() => {
            const tx = payBill({ kind, provider: provider.name, target, amount, plan: plan?.name });
            const token = tx.details.find((d) => d[0] === 'Token')?.[1];
            done('Payment successful', token ? `Your token: ${token}` : `${naira(amount)} ${billTitle[kind].toLowerCase()} for ${target} is done.`, tx.id);
          })
        }
      />
    </Screen>
  );
}

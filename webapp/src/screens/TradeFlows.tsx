import { useEffect, useState } from 'react';
import {
  bettingProviders,
  brandById,
  cableProviders,
  cryptoAssets,
  cryptoBuyNgnPerUsd,
  cryptoBySymbol,
  cryptoSellNgnPerUsd,
  currencySymbols,
  dataPlans,
  discos,
  giftBrands,
  networks,
  sendDenominations,
} from '../lib/catalog';
import { push } from '../lib/nav';
import {
  buyCrypto,
  cryptoQuote,
  depositAddress,
  giftQuote,
  giftSendCost,
  naira,
  payBill,
  sellCrypto,
  sellGiftCard,
  sendGiftCard,
  simulateCryptoDeposit,
  User,
} from '../lib/store';
import { Banner, Button, Chips, copy, Field, fmtInput, parseAmount, PinSheet, Rows, Screen, toast } from '../ui/kit';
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
      setErr((e as Error).message);
    }
  };
  return { open, setOpen, err, setErr, run };
}

function useLockTimer(seconds: number, deps: unknown[]) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    setLeft(seconds);
    const t = setInterval(() => setLeft((x) => (x <= 1 ? seconds : x - 1)), 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return left;
}

// ---------------------------------------------------------------------------

export function SellGift({ initialBrand, initialCurrency, initialFace }: { initialBrand?: string; initialCurrency?: string; initialFace?: string }) {
  const [brandId, setBrand] = useState(initialBrand ?? '');
  const [currency, setCurrency] = useState(initialCurrency ?? 'USD');
  const [cardType, setType] = useState<'physical' | 'ecode'>('physical');
  const [face, setFace] = useState(initialFace ?? '');
  const [code, setCode] = useState('');
  const [photo, setPhoto] = useState<string>('');
  const p = usePinAction();

  if (!brandId)
    return (
      <Screen title="Sell gift card">
        <p className="muted">Which card are you selling?</p>
        <div className="brand-grid">
          {giftBrands.map((b) => (
            <button key={b.id} className="brand" onClick={() => setBrand(b.id)}>
              <span className="brand-logo" style={{ background: b.color }}>
                {b.glyph || b.name[0]}
              </span>
              <span>{b.name}</span>
            </button>
          ))}
        </div>
      </Screen>
    );

  const b = brandById(brandId);
  const currencies = Object.keys(b.rates);
  const cur = currencies.includes(currency) ? currency : currencies[0];
  const value = parseAmount(face);
  const q = giftQuote(brandId, cur, cardType, value);
  const next = () => {
    p.setErr('');
    if (!(value > 0)) return p.setErr('Enter the card value.');
    if (cardType === 'physical' && !photo) return p.setErr('Add a clear photo of the card.');
    if (cardType === 'ecode' && code.trim().length < 6) return p.setErr('Enter the card code.');
    p.setOpen(true);
  };
  return (
    <Screen title={`Sell ${b.name}`} onBack={initialBrand ? undefined : () => setBrand('')} footer={<Button onClick={next}>Sell for {naira(q.payout, 0)}</Button>}>
      <Field label="Card currency">
        <Chips options={currencies} value={cur} onChange={setCurrency} />
      </Field>
      <Field label="Card type">
        <Chips options={['physical', 'ecode'] as const as unknown as ('physical' | 'ecode')[]} value={cardType} onChange={setType} render={(v) => (v === 'physical' ? 'Physical card' : 'E-code')} />
      </Field>
      <Field label={`Card value (${currencySymbols[cur] ?? cur})`}>
        <input inputMode="decimal" value={face} onChange={(e) => setFace(fmtInput(e.target.value))} placeholder="100" />
      </Field>
      {cardType === 'ecode' ? (
        <Field label="Card code">
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX" autoCapitalize="characters" />
        </Field>
      ) : (
        <Field label="Card photo">
          <div className="upload">
            {photo ? <img src={photo} alt="Card" /> : <Icon name="upload" size={26} />}
            <span>{photo ? 'Tap to change photo' : 'Upload a clear photo of the card and receipt'}</span>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setPhoto(URL.createObjectURL(f));
              }}
            />
          </div>
        </Field>
      )}
      <div className="quote">
        <Rows
          rows={[
            ['Rate', `${naira(q.rate, 0)} / ${currencySymbols[cur] ?? cur}1`],
            ['You get', <span className="green">{naira(q.payout)}</span>],
            ['Paid to', 'Your Knock balance'],
          ]}
        />
      </div>
      {p.err && <p className="form-err">{p.err}</p>}
      <PinSheet
        open={p.open}
        onClose={() => p.setOpen(false)}
        summary={
          <>
            Sell {b.name} {cur} {value} for <b>{naira(q.payout)}</b>
          </>
        }
        onOk={() =>
          p.run(() => {
            const tx = sellGiftCard({ brandId, currency: cur, cardType, face: value, code });
            done('Card submitted', `We're checking your ${b.name} card. ${naira(q.payout)} lands in your balance once it's approved.`, tx.id);
          })
        }
      />
    </Screen>
  );
}

// ---------------------------------------------------------------------------

export function Rates() {
  const [tab, setTab] = useState<'Gift cards' | 'Crypto'>('Gift cards');
  return (
    <Screen title="Current rates">
      <Chips options={['Gift cards', 'Crypto'] as ('Gift cards' | 'Crypto')[]} value={tab} onChange={setTab} />
      {tab === 'Gift cards' ? (
        <div className="list-card">
          {giftBrands.map((b) => (
            <button key={b.id} className="list-item" onClick={() => push('sellGift', { brand: b.id })}>
              <span className="brand-logo sm" style={{ background: b.color }}>
                {b.glyph || b.name[0]}
              </span>
              <span className="li-main">
                <b>{b.name}</b>
                <small>
                  {Object.entries(b.rates)
                    .map(([c, r]) => `${c} ${naira(r, 0)}`)
                    .join(' · ')}
                </small>
              </span>
              <Icon name="chevron" size={18} />
            </button>
          ))}
        </div>
      ) : (
        <div className="list-card">
          {cryptoAssets.map((a) => (
            <div key={a.symbol} className="list-item static">
              <span className="coin-ic" style={{ background: a.color }}>
                {a.glyph}
              </span>
              <span className="li-main">
                <b>{a.name}</b>
                <small>
                  We buy {naira(a.usd * cryptoSellNgnPerUsd, 0)} · We sell {naira(a.usd * cryptoBuyNgnPerUsd, 0)}
                </small>
              </span>
            </div>
          ))}
        </div>
      )}
      <p className="tiny center">Sandbox rates. Live rates come from the pricing engine.</p>
    </Screen>
  );
}

// ---------------------------------------------------------------------------

function CoinPicker({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  return (
    <div className="coin-row">
      {cryptoAssets.map((a) => (
        <button key={a.symbol} className={`coin-pick${a.symbol === value ? ' on' : ''}`} onClick={() => onChange(a.symbol)}>
          <span className="coin-ic" style={{ background: a.color }}>
            {a.glyph}
          </span>
          {a.symbol}
        </button>
      ))}
    </div>
  );
}

export function BuyCrypto({ me, initial }: { me: User; initial?: string }) {
  const [sym, setSym] = useState(initial ?? 'USDT');
  const [amt, setAmt] = useState('');
  const p = usePinAction();
  const ngn = parseAmount(amt);
  const a = cryptoBySymbol(sym)!;
  const q = cryptoQuote('buy', sym, ngn);
  const left = useLockTimer(30, [sym, amt]);
  const next = () => {
    p.setErr('');
    if (!(ngn >= 1000)) return p.setErr('Minimum is ₦1,000.');
    if (ngn > me.balance) return p.setErr(`Not enough balance. You have ${naira(me.balance)}.`);
    p.setOpen(true);
  };
  return (
    <Screen title="Buy crypto" footer={<Button onClick={next}>Buy {a.symbol}</Button>}>
      <CoinPicker value={sym} onChange={setSym} />
      <Field label="You pay (₦)" hint={`Balance ${naira(me.balance)}`}>
        <input inputMode="decimal" value={amt} onChange={(e) => setAmt(fmtInput(e.target.value))} placeholder="10,000" />
      </Field>
      <div className="quote">
        <Rows
          rows={[
            ['Price', `${naira(q.ngnPerUnit, 0)} / ${a.symbol}`],
            ['You get', `${ngn ? q.units.toFixed(a.decimals) : '0'} ${a.symbol}`],
            ['Rate locked for', `${left}s`],
          ]}
        />
      </div>
      {p.err && <p className="form-err">{p.err}</p>}
      <PinSheet
        open={p.open}
        onClose={() => p.setOpen(false)}
        summary={
          <>
            Pay <b>{naira(ngn)}</b> for {q.units.toFixed(a.decimals)} {a.symbol}
          </>
        }
        onOk={() =>
          p.run(() => {
            const tx = buyCrypto(sym, ngn);
            done(`${a.symbol} bought`, `${tx.crypto?.units} ${a.symbol} is in your Knock crypto wallet.`, tx.id);
          })
        }
      />
    </Screen>
  );
}

export function SellCrypto({ me, initial }: { me: User; initial?: string }) {
  const [sym, setSym] = useState(initial ?? 'USDT');
  const [mode, setMode] = useState<'From wallet' | 'Deposit address'>((me.crypto[initial ?? 'USDT'] ?? 0) > 0 ? 'From wallet' : 'Deposit address');
  const [amt, setAmt] = useState('');
  const [sim, setSim] = useState('');
  const p = usePinAction();
  const a = cryptoBySymbol(sym)!;
  const held = me.crypto[sym] ?? 0;
  const units = Number(amt.replace(/[^\d.]/g, '')) || 0;
  const rate = a.usd * cryptoSellNgnPerUsd;
  const left = useLockTimer(30, [sym, amt]);
  const addr = depositAddress(sym);
  const next = () => {
    p.setErr('');
    if (!(units > 0)) return p.setErr('Enter an amount.');
    if (units > held + 1e-12) return p.setErr(`You have ${held} ${sym}.`);
    p.setOpen(true);
  };
  return (
    <Screen title="Sell crypto" footer={mode === 'From wallet' && <Button onClick={next}>Sell for {naira(units * rate, 0)}</Button>}>
      <CoinPicker value={sym} onChange={setSym} />
      <Chips options={['From wallet', 'Deposit address'] as ('From wallet' | 'Deposit address')[]} value={mode} onChange={setMode} />
      {mode === 'From wallet' ? (
        <>
          <Field label={`Amount (${sym})`} hint={`In your wallet: ${held} ${sym}`}>
            <div className="prefix">
              <input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ''))} placeholder="0.00" />
              <button className="max" onClick={() => setAmt(String(held))}>
                MAX
              </button>
            </div>
          </Field>
          <div className="quote">
            <Rows
              rows={[
                ['Rate', `${naira(rate, 0)} / ${sym}`],
                ['You get', <span className="green">{naira(units * rate)}</span>],
                ['Rate locked for', `${left}s`],
              ]}
            />
          </div>
          {p.err && <p className="form-err">{p.err}</p>}
        </>
      ) : (
        <>
          <p className="muted">
            Send {sym} on <b>{a.network}</b> to your Knock address. It shows in your wallet after network confirmations, then you sell in one tap.
          </p>
          <div className="addr-card">
            <QR text={addr} />
            <code>{addr}</code>
            <Button kind="secondary" small onClick={() => copy(addr, 'Address copied')}>
              <Icon name="copy" size={16} /> Copy address
            </Button>
          </div>
          <Banner tone="warn">Only send {sym} on {a.network}. Other coins or networks sent here can be lost.</Banner>
          <Field label={`Sandbox: simulate a ${sym} deposit`}>
            <div className="prefix">
              <input inputMode="decimal" value={sim} onChange={(e) => setSim(e.target.value.replace(/[^\d.]/g, ''))} placeholder={sym === 'BTC' ? '0.01' : '100'} />
              <button
                className="max"
                onClick={() => {
                  try {
                    simulateCryptoDeposit(sym, Number(sim));
                    toast(`${sym} deposit detected. Confirming…`);
                    setSim('');
                    setMode('From wallet');
                  } catch (e) {
                    toast((e as Error).message);
                  }
                }}
              >
                Send
              </button>
            </div>
          </Field>
        </>
      )}
      <PinSheet
        open={p.open}
        onClose={() => p.setOpen(false)}
        summary={
          <>
            Sell {units} {sym} for <b>{naira(units * rate)}</b>
          </>
        }
        onOk={() =>
          p.run(() => {
            const tx = sellCrypto(sym, units);
            done(`${sym} sold`, `${naira(tx.amount)} is in your balance.`, tx.id);
          })
        }
      />
    </Screen>
  );
}

/** Decorative QR-style block derived from the address (sandbox; production renders a real QR). */
function QR({ text }: { text: string }) {
  const n = 21;
  let h = 2166136261;
  const cells: boolean[] = [];
  for (let i = 0; i < n * n; i++) {
    h ^= text.charCodeAt(i % text.length) + i;
    h = Math.imul(h, 16777619) >>> 0;
    cells.push((h & 3) === 0 || (h & 5) === 1);
  }
  const finder = (x: number, y: number) => {
    for (const [fx, fy] of [
      [0, 0],
      [n - 7, 0],
      [0, n - 7],
    ]) {
      const dx = x - fx,
        dy = y - fy;
      if (dx >= 0 && dx < 7 && dy >= 0 && dy < 7) return dx === 0 || dy === 0 || dx === 6 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4) ? 1 : 0;
    }
    return -1;
  };
  return (
    <svg className="qr" viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges">
      {cells.map((c, i) => {
        const x = i % n,
          y = Math.floor(i / n);
        const f = finder(x, y);
        return (f === 1 || (f === -1 && c)) && <rect key={i} x={x} y={y} width={1} height={1} />;
      })}
    </svg>
  );
}

// ---------------------------------------------------------------------------

export function SendGift({ me, initialBrand }: { me: User; initialBrand?: string }) {
  const sendable = giftBrands.filter((b) => b.sendable);
  const [brandId, setBrand] = useState(initialBrand ?? sendable[0].id);
  const b = brandById(brandId);
  const currencies = Object.keys(b.rates);
  const [currency, setCurrency] = useState('USD');
  const cur = currencies.includes(currency) ? currency : currencies[0];
  const [value, setValue] = useState(25);
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const p = usePinAction();
  const cost = giftSendCost(brandId, cur, value);
  const next = () => {
    p.setErr('');
    if (!/^\S+@\S+\.\S+$/.test(to.trim())) return p.setErr("Enter the recipient's email.");
    if (cost > me.balance) return p.setErr(`Not enough balance. You have ${naira(me.balance)}.`);
    p.setOpen(true);
  };
  return (
    <Screen title="Send a gift card" footer={<Button onClick={next}>Pay {naira(cost, 0)}</Button>}>
      <Field label="Card">
        <select value={brandId} onChange={(e) => setBrand(e.target.value)}>
          {sendable.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Currency">
        <Chips options={currencies} value={cur} onChange={setCurrency} />
      </Field>
      <Field label="Value">
        <Chips options={sendDenominations.map(String)} value={String(value)} onChange={(v) => setValue(Number(v))} render={(v) => `${currencySymbols[cur] ?? ''}${v}`} />
      </Field>
      <Field label="Recipient email">
        <input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="friend@example.com" />
      </Field>
      <Field label="Message (optional)">
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="Happy birthday!" />
      </Field>
      <div className="quote">
        <Rows
          rows={[
            ['Card', `${b.name} ${currencySymbols[cur] ?? cur}${value}`],
            ['You pay', naira(cost)],
          ]}
        />
      </div>
      {p.err && <p className="form-err">{p.err}</p>}
      <PinSheet
        open={p.open}
        onClose={() => p.setOpen(false)}
        summary={
          <>
            Send {b.name} {currencySymbols[cur]}
            {value} to {to} for <b>{naira(cost)}</b>
          </>
        }
        onOk={() =>
          p.run(() => {
            const tx = sendGiftCard({ brandId, currency: cur, value, to, note });
            done('Gift sent', `${to} will get the ${b.name} card by email.`, tx.id);
          })
        }
      />
    </Screen>
  );
}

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
const billTitle: Record<BillKind, string> = { airtime: 'Buy airtime', data: 'Buy data', electricity: 'Electricity', cable: 'Cable TV', betting: 'Fund betting wallet' };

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
          <Chips options={providers.map((x) => x.id)} value={prov} onChange={(v) => (setProv(v), setPlan(''))} render={(v) => providers.find((x) => x.id === v)!.name} />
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

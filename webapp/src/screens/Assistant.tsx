// Knock AI: the conversational front door. The assistant only understands and
// guides; prices come from the same quote functions the screens use, and
// nothing moves until the customer approves with their PIN.
// Sandbox: intent matching is rule-based in the browser. Production swaps
// parse() for the backend assistant endpoint; the action cards stay the same.
import { ReactNode, useEffect, useRef, useState } from 'react';
import { brandById, cableProviders, cryptoAssets, cryptoBuyNgnPerUsd, cryptoSellNgnPerUsd, dataPlans, giftBrands, networks } from '../lib/catalog';
import { push } from '../lib/nav';
import { buyCrypto, cryptoQuote, giftQuote, naira, payBill, sellCrypto, Tx, User } from '../lib/store';
import { Button, Mark, PinSheet, Rows, Screen } from '../ui/kit';
import { Icon } from '../ui/Icon';

type Action = { label: string; rows: [string, string][]; run: () => Tx; doneText: (tx: Tx) => string };
type Msg = { id: number; from: 'me' | 'bot'; text: ReactNode; action?: Action; nav?: { label: string; route: string; params?: Record<string, string> }[]; state?: 'open' | 'done' | 'cancelled' };

let saved: Msg[] | null = null;
let seq = 1;

const suggestions = ['Sell my $100 Apple card', 'Buy ₦1,000 MTN airtime', 'Buy ₦20,000 of USDT', 'What’s my balance?', 'Pay DStv Compact'];

function amountNgn(t: string): number {
  const m = t.match(/(?:₦|ngn|n)\s?([\d,]+(?:\.\d+)?)(k)?|([\d,]+(?:\.\d+)?)(k)?\s?(?:naira|ngn)/i) || t.match(/\b([\d,]{3,}(?:\.\d+)?)(k)?\b/);
  if (!m) return 0;
  const num = Number((m[1] ?? m[3]).replace(/,/g, ''));
  return (m[2] ?? m[4]) ? num * 1000 : num;
}

function parse(text: string, me: User): Omit<Msg, 'id' | 'from'> {
  const t = text.toLowerCase();
  const phone = t.match(/\b0[789][01]\d{8}\b/)?.[0];
  const coin = cryptoAssets.find((a) => new RegExp(`\\b(${a.symbol.toLowerCase()}|${a.name.toLowerCase()})\\b`).test(t));
  const brand = giftBrands.find((b) => t.includes(b.name.toLowerCase()) || t.includes(b.id.replace('_', ' ')));
  const net = networks.find((n) => new RegExp(`\\b${n.name.toLowerCase()}\\b`).test(t));

  if (/balance|how much (do i|have i)/.test(t)) {
    const coins = cryptoAssets.filter((a) => (me.crypto[a.symbol] ?? 0) > 0).map((a) => `${me.crypto[a.symbol]} ${a.symbol}`);
    return { text: `Your balance is ${naira(me.balance)}.${coins.length ? ` In your crypto wallet: ${coins.join(', ')}.` : ''}` };
  }

  if (/\b(deposit|fund|add money|top ?up my (account|wallet))\b/.test(t))
    return {
      text: `Transfer to ${me.accountNumber} (9PSB, Knock / ${me.name}). It lands in your balance automatically.`,
      nav: [{ label: 'Open deposit', route: 'deposit' }],
    };

  if (/withdraw|cash ?out|send to (my )?bank/.test(t))
    return me.tier < 2
      ? { text: 'Withdrawals open at Tier 2. Verify your BVN and NIN first, it takes a minute.', nav: [{ label: 'Verify now', route: 'verify' }] }
      : { text: 'Sure. Pick your bank and account on the next screen.', nav: [{ label: 'Withdraw', route: 'withdraw' }] };

  if (/rate|price|how much is/.test(t) && !/\bbuy\b|\bsell\b/.test(t)) {
    if (brand) return { text: `${brand.name}: ${Object.entries(brand.rates).map(([c, r]) => `${c} ${naira(r, 0)}`).join(', ')} per unit (physical card).`, nav: [{ label: `Sell ${brand.name}`, route: 'sellGift', params: { brand: brand.id } }] };
    if (coin) return { text: `${coin.name}: we buy at ${naira(coin.usd * cryptoSellNgnPerUsd, 0)} and sell at ${naira(coin.usd * cryptoBuyNgnPerUsd, 0)} per ${coin.symbol}.` };
    return { text: 'Here are today’s rates.', nav: [{ label: 'See rates', route: 'rates' }] };
  }

  if (/airtime|recharge/.test(t)) {
    const amt = amountNgn(t.replace(/\b0[789][01]\d{8}\b/, ''));
    const n = net ?? networks[0];
    const to = phone ?? me.phone;
    if (!amt) return { text: `How much ${n.name} airtime, and for which number? For example "₦500 ${n.name} airtime for ${me.phone}".` };
    return {
      text: `${n.name} airtime of ${naira(amt, 0)} for ${to}. Approve with your PIN?`,
      action: {
        label: `Pay ${naira(amt, 0)}`,
        rows: [
          ['Network', n.name],
          ['Phone', to],
          ['Amount', naira(amt)],
        ],
        run: () => payBill({ kind: 'airtime', provider: n.name, target: to, amount: amt }),
        doneText: () => `Done ✓ ${naira(amt, 0)} ${n.name} airtime sent to ${to}.`,
      },
    };
  }

  if (/\bdata\b|\d+\s?gb/.test(t)) {
    const gb = t.match(/(\d+)\s?gb/)?.[1];
    const plan = dataPlans.find((p) => p.name === `${gb}GB`);
    const n = net ?? networks[0];
    const to = phone ?? me.phone;
    if (!plan) return { text: `Which plan? ${dataPlans.map((p) => `${p.name} ${naira(p.price, 0)}`).join(', ')}.`, nav: [{ label: 'Buy data', route: 'bill', params: { kind: 'data' } }] };
    return {
      text: `${n.name} ${plan.name} (${plan.detail}) for ${to} costs ${naira(plan.price, 0)}. Approve?`,
      action: {
        label: `Pay ${naira(plan.price, 0)}`,
        rows: [
          ['Plan', `${n.name} ${plan.name} · ${plan.detail}`],
          ['Phone', to],
          ['Amount', naira(plan.price)],
        ],
        run: () => payBill({ kind: 'data', provider: n.name, target: to, amount: plan.price, plan: plan.name }),
        doneText: () => `Done ✓ ${plan.name} is on ${to}.`,
      },
    };
  }

  const cable = cableProviders.find((c) => t.includes(c.name.toLowerCase()));
  if (cable) {
    const plan = cable.plans?.find((p) => t.includes(p.name.toLowerCase()));
    return {
      text: plan ? `${cable.name} ${plan.name} is ${naira(plan.price, 0)}. Enter your smartcard number on the next screen.` : `Which ${cable.name} plan? ${cable.plans?.map((p) => `${p.name} ${naira(p.price, 0)}`).join(', ')}.`,
      nav: [{ label: `Pay ${cable.name}`, route: 'bill', params: { kind: 'cable', provider: cable.id, ...(plan ? { plan: plan.id } : {}) } }],
    };
  }

  if (/electric|light|nepa|prepaid meter|meter/.test(t)) return { text: 'I’ll open electricity. Pick your DisCo and enter your meter number.', nav: [{ label: 'Electricity', route: 'bill', params: { kind: 'electricity' } }] };

  if (/\bbuy\b/.test(t) && coin) {
    const amt = amountNgn(t);
    if (!amt) return { text: `How much ${coin.symbol} do you want, in Naira? For example "buy ₦20,000 of ${coin.symbol}".` };
    const q = cryptoQuote('buy', coin.symbol, amt);
    return {
      text: `${naira(amt, 0)} buys about ${q.units.toFixed(coin.decimals)} ${coin.symbol} at ${naira(q.ngnPerUnit, 0)} each. Approve?`,
      action: {
        label: `Buy ${coin.symbol}`,
        rows: [
          ['You pay', naira(amt)],
          ['You get', `${q.units.toFixed(coin.decimals)} ${coin.symbol}`],
          ['Price', `${naira(q.ngnPerUnit, 0)} / ${coin.symbol}`],
        ],
        run: () => buyCrypto(coin.symbol, amt),
        doneText: (tx) => `Done ✓ ${tx.crypto?.units} ${coin.symbol} is in your crypto wallet.`,
      },
    };
  }

  if (/\bsell\b/.test(t) && coin) {
    const held = me.crypto[coin.symbol] ?? 0;
    const units = Number(t.match(new RegExp(`([\\d.]+)\\s?(${coin.symbol.toLowerCase()}|${coin.name.toLowerCase()})`))?.[1] ?? (/\ball\b/.test(t) ? held : 0));
    if (!held) return { text: `You don’t have ${coin.symbol} with Knock yet. Send it to your deposit address, then sell.`, nav: [{ label: `Get ${coin.symbol} address`, route: 'sellCrypto', params: { symbol: coin.symbol } }] };
    if (!units) return { text: `You have ${held} ${coin.symbol}. How much do you want to sell? Say "sell all ${coin.symbol}" to sell everything.` };
    const rate = coin.usd * cryptoSellNgnPerUsd;
    return {
      text: `${units} ${coin.symbol} at ${naira(rate, 0)} each gets you ${naira(units * rate)}. Approve?`,
      action: {
        label: `Sell for ${naira(units * rate, 0)}`,
        rows: [
          ['You sell', `${units} ${coin.symbol}`],
          ['You get', naira(units * rate)],
        ],
        run: () => sellCrypto(coin.symbol, units),
        doneText: (tx) => `Done ✓ ${naira(tx.amount)} is in your balance.`,
      },
    };
  }

  if ((/\bsell\b|card/.test(t) && brand) || /gift ?card/.test(t)) {
    if (!brand) return { text: 'Which card? I can price Apple, Amazon, Steam, Google Play, Razer Gold, eBay, Xbox, PlayStation and more.', nav: [{ label: 'Sell gift card', route: 'sellGift' }] };
    const face = Number(t.match(/[$£€]\s?([\d,]+)|([\d,]+)\s?(?:usd|dollars?|gbp|eur)/)?.slice(1).find(Boolean)?.replace(/,/g, '') ?? 0);
    const cur = /£|gbp|pound/.test(t) ? 'GBP' : /€|eur/.test(t) ? 'EUR' : 'USD';
    const b = brandById(brand.id);
    if (!b.rates[cur]) return { text: `${b.name} ${cur} cards aren’t supported yet. We take ${Object.keys(b.rates).join(', ')}.` };
    const q = giftQuote(b.id, cur, 'physical', face || 100);
    return {
      text: face
        ? `${b.name} ${cur} ${face}: rate is ${naira(q.rate, 0)} per ${cur}, so you get ${naira(q.payout, 0)}. Add the card photo or code on the next screen and I’ll submit it.`
        : `${b.name} ${cur} is ${naira(q.rate, 0)} per ${cur} today. How much is the card?`,
      nav: [{ label: `Sell ${b.name} card`, route: 'sellGift', params: { brand: b.id, currency: cur, ...(face ? { face: String(face) } : {}) } }],
    };
  }

  if (/^(hi|hello|hey|good (morning|afternoon|evening))/.test(t)) return { text: `Hi ${me.name.split(' ')[0]} 👋 What do you want to do today?` };

  return { text: 'I can sell gift cards and crypto, buy crypto, airtime and data, pay bills, and check your balance or rates. Try one of these:' };
}

export function Assistant({ me }: { me: User }) {
  const [msgs, setMsgs] = useState<Msg[]>(
    saved ?? [{ id: seq++, from: 'bot', text: `Hi ${me.name.split(' ')[0]}, I’m Knock. Tell me what you want to do and I’ll price it. Nothing moves until you approve.` }],
  );
  const [input, setInput] = useState('');
  const [pinFor, setPinFor] = useState<Msg | null>(null);
  const [typing, setTyping] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    saved = msgs;
    end.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs, typing]);

  const send = (text: string) => {
    if (!text.trim()) return;
    setInput('');
    setMsgs((m) => [...m, { id: seq++, from: 'me', text }]);
    setTyping(true);
    setTimeout(() => {
      setTyping(false);
      const r = parse(text, me);
      setMsgs((m) => [...m, { id: seq++, from: 'bot', ...r, state: r.action ? 'open' : undefined }]);
    }, 550);
  };

  const settle = (msg: Msg, state: 'done' | 'cancelled', reply: string) =>
    setMsgs((m) => [...m.map((x) => (x.id === msg.id ? { ...x, state } : x)), { id: seq++, from: 'bot', text: reply }]);

  return (
    <Screen title="Knock AI" action={<Mark size={26} />}>
      <div className="chat">
        {msgs.map((m) => (
          <div key={m.id} className={`msg ${m.from}`}>
            <div className="bubble">{m.text}</div>
            {m.action && (
              <div className={`action-card ${m.state}`}>
                <Rows rows={m.action.rows} />
                {m.state === 'open' ? (
                  <div className="action-btns">
                    <Button small onClick={() => setPinFor(m)}>
                      {m.action.label}
                    </Button>
                    <Button small kind="ghost" onClick={() => settle(m, 'cancelled', 'Okay, cancelled. Nothing was charged.')}>
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <small className="action-state">{m.state === 'done' ? 'Approved' : 'Cancelled'}</small>
                )}
              </div>
            )}
            {m.nav && (
              <div className="nav-btns">
                {m.nav.map((n) => (
                  <Button key={n.label} small kind="secondary" onClick={() => push(n.route, n.params)}>
                    {n.label} <Icon name="chevron" size={16} />
                  </Button>
                ))}
              </div>
            )}
          </div>
        ))}
        {typing && (
          <div className="msg bot">
            <div className="bubble typing">
              <i />
              <i />
              <i />
            </div>
          </div>
        )}
        {msgs.length < 3 && (
          <div className="suggest">
            {suggestions.map((s) => (
              <button key={s} onClick={() => send(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        <div ref={end} />
      </div>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Tell Knock what you want…" enterKeyHint="send" />
        <button type="submit" aria-label="Send" disabled={!input.trim()}>
          <Icon name="send" size={20} />
        </button>
      </form>
      <PinSheet
        open={!!pinFor}
        onClose={() => setPinFor(null)}
        summary={pinFor?.action?.label}
        onOk={() => {
          const m = pinFor!;
          setPinFor(null);
          try {
            const tx = m.action!.run();
            settle(m, 'done', m.action!.doneText(tx));
          } catch (e) {
            setMsgs((x) => [...x, { id: seq++, from: 'bot', text: `That didn’t go through: ${(e as Error).message}` }]);
          }
        }}
      />
    </Screen>
  );
}

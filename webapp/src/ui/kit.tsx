import React, { ReactNode, useEffect, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { haptic, useDragToClose } from '../lib/feel';
import { back } from '../lib/nav';
import { checkPin } from '../lib/store';
import { Icon } from './Icon';

export function Screen({ title, children, action, footer, onBack }: { title?: string; children: ReactNode; action?: ReactNode; footer?: ReactNode; onBack?: () => void }) {
  return (
    <div className="screen">
      <header className="topbar">
        <button className="iconbtn" onClick={onBack ?? back} aria-label="Back">
          <Icon name="back" />
        </button>
        <h1>{title}</h1>
        <div className="topbar-action">{action}</div>
      </header>
      <main className="screen-body">{children}</main>
      {footer && <footer className="screen-footer">{footer}</footer>}
    </div>
  );
}

export function Button({ children, onClick, kind = 'primary', disabled, type = 'button', small }: { children: ReactNode; onClick?: () => void; kind?: 'primary' | 'secondary' | 'ghost' | 'danger'; disabled?: boolean; type?: 'button' | 'submit'; small?: boolean }) {
  return (
    <button type={type} className={`btn btn-${kind}${small ? ' btn-sm' : ''}`} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function Chips<T extends string>({ options, value, onChange, render }: { options: T[]; value: T; onChange: (v: T) => void; render?: (v: T) => ReactNode }) {
  return (
    <div className="chips">
      {options.map((o) => (
        <button type="button" key={o} className={`chip${o === value ? ' chip-on' : ''}`} onClick={() => (o !== value && haptic(), onChange(o))}>
          {render ? render(o) : o}
        </button>
      ))}
    </div>
  );
}

export function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <div className="rows">
      {rows.map(([k, v]) => (
        <div className="row" key={k}>
          <span>{k}</span>
          <b>{v}</b>
        </div>
      ))}
    </div>
  );
}

export function Banner({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' }) {
  return <div className={`banner banner-${tone}`}>{children}</div>;
}

export function Sheet({ open, onClose, children, title }: { open: boolean; onClose: () => void; children: ReactNode; title?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useDragToClose(ref, onClose, open);
  if (!open) return null;
  return (
    <div className="sheet-scrim" onClick={onClose}>
      <div className="sheet" ref={ref} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="sheet-grip" />
        {title && <h2 className="sheet-title">{title}</h2>}
        {children}
      </div>
    </div>
  );
}

/** Asks for the 4-digit transaction PIN, then runs onOk. The user authorizes every money movement. */
export function PinSheet({ open, onClose, onOk, title = 'Enter your PIN', summary }: { open: boolean; onClose: () => void; onOk: () => void; title?: string; summary?: ReactNode }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    if (open) {
      setPin('');
      setErr('');
    }
  }, [open]);
  const press = (d: string) => {
    setErr('');
    if (d === '<') return setPin((p) => p.slice(0, -1));
    const next = (pin + d).slice(0, 4);
    setPin(next);
    if (next.length === 4) {
      setTimeout(async () => {
        try {
          if (await checkPin(next)) {
            haptic('success');
            onOk();
            return;
          }
          setErr('Wrong PIN. Try again.');
        } catch (e) {
          setErr((e as Error).message);
        }
        haptic('error');
        setPin('');
      }, 120);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {summary && <div className="pin-summary">{summary}</div>}
      <PinDots value={pin} error={!!err} />
      <p className="pin-err">{err || ' '}</p>
      <Keypad onPress={press} />
    </Sheet>
  );
}

/**
 * Withdrawal confirmation: shows exactly where the money goes and what it costs,
 * then asks for the PIN. Nothing moves until the person confirms both.
 */
export function ReviewSheet({
  open,
  onClose,
  onOk,
  title = 'Check and confirm',
  amount,
  rows,
  warning,
  hold,
}: {
  open: boolean;
  onClose: () => void;
  onOk: () => void;
  title?: string;
  amount: ReactNode;
  rows: [string, ReactNode][];
  warning?: ReactNode;
  hold?: ReactNode;
}) {
  const [step, setStep] = useState<'review' | 'pin'>('review');
  const [ticked, setTicked] = useState(false);
  useEffect(() => {
    if (open) {
      setStep('review');
      setTicked(false);
    }
  }, [open]);
  if (step === 'pin') return <PinSheet open={open} onClose={onClose} onOk={onOk} title="Enter your PIN to send" summary={<>Sending {amount}</>} />;
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="review">
        <div className="review-amt">{amount}</div>
        <Rows rows={rows} />
        {warning && <Banner tone="warn">{warning}</Banner>}
        {hold && <Banner>{hold}</Banner>}
        <label className="review-tick">
          <input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} />
          <span>I've checked the details. Payments to the wrong account may not be recoverable.</span>
        </label>
        <Button disabled={!ticked} onClick={() => (haptic(), setStep('pin'))}>
          Confirm and enter PIN
        </Button>
        <Button kind="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Sheet>
  );
}

export function PinDots({ value, error }: { value: string; error?: boolean }) {
  return (
    <div className={`pin-dots${error ? ' pin-dots-err' : ''}`}>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={i < value.length ? 'on' : ''} />
      ))}
    </div>
  );
}

export function Keypad({ onPress }: { onPress: (d: string) => void }) {
  return (
    <div className="keypad">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '<'].map((k, i) =>
        k === '' ? (
          <span key={i} />
        ) : (
          <button type="button" key={i} onClick={() => (haptic(), onPress(k))} aria-label={k === '<' ? 'Delete' : k}>
            {k === '<' ? <Icon name="back" /> : k}
          </button>
        ),
      )}
    </div>
  );
}

let toastSet: ((s: string) => void) | null = null;
export function toast(msg: string) {
  toastSet?.(msg);
}
export function ToastHost() {
  const [msg, setMsg] = useState('');
  useEffect(() => {
    toastSet = setMsg;
    const on = (e: Event) => setMsg((e as CustomEvent<string>).detail);
    window.addEventListener('knock-toast', on);
    return () => {
      toastSet = null;
      window.removeEventListener('knock-toast', on);
    };
  }, []);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(''), 2600);
    return () => clearTimeout(t);
  }, [msg]);
  return msg ? <div className="toast">{msg}</div> : null;
}

export function copy(text: string, label = 'Copied') {
  navigator.clipboard?.writeText(text).then(
    () => toast(label),
    () => toast('Could not copy'),
  );
}

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {initials}
    </span>
  );
}

export function Mark({ size = 28 }: { size?: number }) {
  return <img className="mark" src="/knock_mark.svg" width={size} height={size} alt="" />;
}

export function Empty({ icon, title, body }: { icon: string; title: string; body: string }) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name={icon} size={28} />
      </span>
      <b>{title}</b>
      <p>{body}</p>
    </div>
  );
}

export const parseAmount = (s: string) => Number(s.replace(/[^\d.]/g, '')) || 0;
export const fmtInput = (s: string) => {
  const clean = s.replace(/[^\d.]/g, '');
  const [i, d] = clean.split('.');
  const int = i ? Number(i).toLocaleString('en-NG') : '';
  return d !== undefined ? `${int || '0'}.${d.slice(0, 2)}` : int;
};

/** A colour family for each icon, so lists and shortcuts aren't a wall of grey. */
const tones: Record<string, string> = {
  dollar: 'green', bank: 'green', shield: 'green', ball: 'green', arrowDownLeft: 'green', plus: 'green',
  send: 'blue', wifi: 'blue', user: 'blue', search: 'blue',
  download: 'teal', trend: 'teal', bitcoin: 'teal',
  globe: 'violet', tv: 'violet', help: 'violet', lock: 'violet', key: 'violet', fingerprint: 'teal', devices: 'blue', snow: 'blue', pin: 'orange',
  phone: 'orange', arrowUpRight: 'orange', tag: 'orange',
  bolt: 'amber', sparkle: 'amber', clock: 'amber', gift: 'amber',
  receipt: 'pink', history: 'pink', download2: 'pink',
  logout: 'red',
};
export const tone = (icon: string) => `t-${tones[icon] ?? 'grey'}`;

/** Confetti burst for success moments. Pure CSS; hidden when the phone asks for less motion. */
export function Confetti({ count = 26 }: { count?: number }) {
  const colors = ['#C6F432', '#00B140', '#FF5000', '#2F80ED', '#9B51E0', '#F2C94C'];
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2 + (i % 3) * 0.2;
        const dist = 110 + ((i * 37) % 90);
        const style = {
          '--x': `${Math.cos(angle) * dist}px`,
          '--y': `${Math.sin(angle) * dist - 40}px`,
          '--r': `${(i * 53) % 360}deg`,
          '--d': `${(i % 5) * 40}ms`,
          background: colors[i % colors.length],
          borderRadius: i % 3 === 0 ? '50%' : '2px',
        } as React.CSSProperties;
        return <i key={i} style={style} />;
      })}
    </div>
  );
}

/** QR code drawn as SVG, so wallets can scan a receive address. */
export function Qr({ text, size = 176 }: { text: string; size?: number }) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  return (
    <svg className="qr" width={size} height={size} viewBox={`-2 -2 ${n + 4} ${n + 4}`} role="img" aria-label="QR code">
      <rect x={-2} y={-2} width={n + 4} height={n + 4} fill="#fff" />
      <path d={d} fill="#0B1410" shapeRendering="crispEdges" />
    </svg>
  );
}

/** Coin badge for USDT / USDC. */
export function CoinBadge({ symbol, size = 22 }: { symbol: string; size?: number }) {
  const c = symbol === 'USDC' ? ['#2775CA', '$'] : ['#26A17B', '₮'];
  return (
    <span className="coin-badge" style={{ width: size, height: size, background: c[0], fontSize: size * 0.58 }}>
      {c[1]}
    </span>
  );
}

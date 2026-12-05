import { ReactNode, useEffect, useRef, useState } from 'react';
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
        if (await checkPin(next)) {
          haptic('success');
          onOk();
        } else {
          haptic('error');
          setErr('Wrong PIN. Try again.');
          setPin('');
        }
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
    return () => {
      toastSet = null;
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

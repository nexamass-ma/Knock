import { ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ApiError, rpc, toApiError } from '../lib/api';
import { initials } from '../lib/format';
import { Icon } from './Icon';

// ---------- data loading ----------

export function useRpc<T = any>(fn: string, args: Record<string, unknown> = {}, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const load = useCallback(async () => {
    const n = ++seq.current;
    setLoading(true);
    try {
      const r = await rpc<T>(fn, args);
      if (n === seq.current) {
        setData(r);
        setError(null);
      }
    } catch (e) {
      if (n === seq.current) setError(toApiError(e));
    } finally {
      if (n === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fn, JSON.stringify(args)]);
  useEffect(() => {
    load();
  }, [load, ...deps]);
  return { data, error, loading, reload: load, setData };
}

export function Gate<T>({ q, children, skeleton }: { q: { data: T | null; error: ApiError | null; loading: boolean; reload: () => void }; children: (d: T) => ReactNode; skeleton?: ReactNode }) {
  if (q.error && !q.data) return <ErrorBox error={q.error} onRetry={q.reload} />;
  if (!q.data) return <>{skeleton ?? <Skeleton rows={5} />}</>;
  return <>{children(q.data)}</>;
}

// ---------- toasts ----------

const ToastCtx = createContext<(msg: string, tone?: 'ok' | 'bad') => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastHost({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ msg: string; tone: 'ok' | 'bad'; id: number } | null>(null);
  const show = useCallback((msg: string, tone: 'ok' | 'bad' = 'ok') => {
    const id = Date.now();
    setT({ msg, tone, id });
    setTimeout(() => setT((c) => (c?.id === id ? null : c)), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {t && (
        <div className={'toast ' + t.tone} role="status">
          <Icon name={t.tone === 'ok' ? 'check' : 'alert'} size={18} />
          {t.msg}
        </div>
      )}
    </ToastCtx.Provider>
  );
}

// ---------- pieces ----------

export function PageHead({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p className="muted">{sub}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className = '', pad = true }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={'card ' + className}>
      {(title || actions) && (
        <div className="card-head">
          <h2>{title}</h2>
          {actions}
        </div>
      )}
      <div className={pad ? 'card-body' : ''}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, sub, tone, icon, href }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'good' | 'warn' | 'bad' | 'hero'; icon?: string; href?: string }) {
  const body = (
    <>
      <div className="stat-top">
        {icon && (
          <span className={'stat-icon ' + (tone ?? '')}>
            <Icon name={icon} size={18} />
          </span>
        )}
        <span className="stat-label">{label}</span>
      </div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </>
  );
  return href ? (
    <a className={'stat link ' + (tone ?? '')} href={href}>
      {body}
    </a>
  ) : (
    <div className={'stat ' + (tone ?? '')}>{body}</div>
  );
}

export function Badge({ children, tone = 'grey' }: { children: ReactNode; tone?: 'green' | 'orange' | 'red' | 'grey' | 'blue' | 'dark' }) {
  return <span className={'badge ' + tone}>{children}</span>;
}

export function StatusBadge({ status }: { status: string }) {
  const tone = status === 'completed' || status === 'applied' || status === 'released' ? 'green' : status === 'pending' || status === 'open' ? 'orange' : status === 'failed' || status === 'rejected' ? 'red' : 'grey';
  const label = status === 'open' ? 'On hold' : status.charAt(0).toUpperCase() + status.slice(1);
  return <Badge tone={tone}>{label}</Badge>;
}

export function Avatar({ name, size = 36 }: { name?: string | null; size?: number }) {
  const hue = [...(name ?? '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38, background: `hsl(${hue} 55% 92%)`, color: `hsl(${hue} 45% 30%)` }}>
      {initials(name)}
    </span>
  );
}

export function Empty({ icon = 'check', title, sub }: { icon?: string; title: string; sub?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name={icon} size={22} />
      </span>
      <b>{title}</b>
      {sub && <p className="muted">{sub}</p>}
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: ApiError; onRetry?: () => void }) {
  return (
    <div className="errbox">
      <Icon name="alert" size={20} />
      <div className="grow">
        <b>{error.code === 'forbidden' ? 'No access' : error.code === 'missing' ? 'Not switched on yet' : 'Something went wrong'}</b>
        <p>{error.message}</p>
      </div>
      {onRetry && error.code !== 'forbidden' && (
        <button className="btn sm ghost" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Skeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="skeleton">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="sk-row" style={{ width: `${92 - (i % 3) * 14}%` }} />
      ))}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  useEffect(() => {
    const t = setTimeout(() => v !== value && onChange(v), 300);
    return () => clearTimeout(t);
  }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <label className="search">
      <Icon name="search" size={18} />
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} type="search" enterKeyHint="search" />
      {v && (
        <button aria-label="Clear" onClick={() => (setV(''), onChange(''))}>
          <Icon name="close" size={16} />
        </button>
      )}
    </label>
  );
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string, number?][] }) {
  return (
    <div className="seg" role="tablist">
      {options.map(([k, l, n]) => (
        <button key={k} role="tab" aria-selected={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>
          {l}
          {n != null && n > 0 && <span className="seg-n">{n}</span>}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function KV({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="kv">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

// ---------- sheets (bottom sheet on phones, centred dialog on desktop) ----------

export function Sheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    document.body.classList.add('locked');
    return () => {
      window.removeEventListener('keydown', k);
      document.body.classList.remove('locked');
    };
  }, [onClose]);
  return (
    <div className="sheet-wrap" onClick={onClose}>
      <div className={'sheet' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grab" />
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" size={20} />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

/** Confirms a staff action and asks for the reason that goes in the audit log. */
export function ActionSheet({
  title, body, confirm, tone = 'primary', needReason = true, onRun, onClose, onDone, children,
}: {
  title: string; body?: ReactNode; confirm: string; tone?: 'primary' | 'danger'; needReason?: boolean;
  onRun: (reason: string) => Promise<unknown>; onClose: () => void; onDone?: () => void; children?: ReactNode;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const toast = useToast();
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      await onRun(reason.trim());
      toast('Done. Saved to the audit log.');
      onDone?.();
      onClose();
    } catch (e) {
      setErr(toApiError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="stack">
        {body && <div className="muted">{body}</div>}
        {children}
        {needReason && (
          <Field label="Reason" hint="Required. Staff and auditors will read this.">
            <textarea className="input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What happened and why" autoFocus />
          </Field>
        )}
        {err && <ErrorBox error={err} />}
        <button className={'btn ' + (tone === 'danger' ? 'danger' : 'primary')} disabled={busy || (needReason && reason.trim().length < 4)} onClick={go}>
          {busy ? 'Working…' : confirm}
        </button>
      </div>
    </Sheet>
  );
}

// ---------- charts ----------

export function Bars({ data, value, label, format, accent }: { data: any[]; value: (d: any) => number; label: (d: any) => string; format: (n: number) => string; accent?: boolean }) {
  const max = Math.max(1, ...data.map(value));
  const [hover, setHover] = useState<number | null>(null);
  const h = hover ?? data.length - 1;
  return (
    <div className="bars-wrap">
      <div className="bars-read">
        <b>{format(value(data[h] ?? {}))}</b>
        <span className="muted">{data[h] ? label(data[h]) : ''}</span>
      </div>
      <div className="bars" onMouseLeave={() => setHover(null)}>
        {data.map((d, i) => (
          <button key={i} className={'bar' + (i === h ? ' on' : '') + (accent ? ' accent' : '')} onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} aria-label={`${label(d)}: ${format(value(d))}`}>
            <span style={{ height: `${Math.max(3, (value(d) / max) * 100)}%` }} />
          </button>
        ))}
      </div>
    </div>
  );
}

export function useMedia(q: string) {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mm = window.matchMedia(q);
    const f = () => setM(mm.matches);
    mm.addEventListener('change', f);
    return () => mm.removeEventListener('change', f);
  }, [q]);
  return m;
}

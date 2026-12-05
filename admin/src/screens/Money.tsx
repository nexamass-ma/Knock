import { useEffect, useState } from 'react';
import { Me } from '../App';
import { ago, dt, kindLabel, naira, txAmount, usd } from '../lib/format';
import { Icon } from '../ui/Icon';
import { Avatar, Badge, Card, Empty, Gate, KV, PageHead, SearchBox, Segmented, Sheet, StatusBadge, useRpc } from '../ui/kit';
import { Pager } from './Customers';

export function TxSheet({ t, onClose }: { t: any; onClose: () => void }) {
  const details: [string, string][] = Array.isArray(t.details) ? t.details.filter((x: any) => Array.isArray(x)) : [];
  return (
    <Sheet title={t.title} onClose={onClose}>
      <div className="tx-hero">
        <b className={Number(t.amount_ngn) > 0 || Number(t.amount_usd) > 0 ? 'pos' : ''}>{txAmount(t.amount_ngn, t.amount_usd)}</b>
        <StatusBadge status={t.status} />
      </div>
      <KV
        rows={[
          ['Customer', t.user_id ? <a href={`#/customers/${t.user_id}`} onClick={onClose}>{t.name ?? 'Open customer'}</a> : t.name],
          ['Type', kindLabel(t.kind)],
          ['When', dt(t.created_at)],
          ['Reference', <span className="mono">{t.ref ?? '—'}</span>],
          ['Transaction id', <span className="mono">{t.id}</span>],
          ...details.map(([k, v]) => [k, <span className="wrap">{String(v)}</span>] as [string, React.ReactNode]),
        ]}
      />
    </Sheet>
  );
}

export function TxList({ rows, onOpen, showWho = true }: { rows: any[]; onOpen: (t: any) => void; showWho?: boolean }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {showWho && <th>Customer</th>}
            <th>Transaction</th>
            <th className="num">Amount</th>
            <th>Status</th>
            <th>When</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.user_id + t.id} onClick={() => onOpen(t)}>
              {showWho && (
                <td data-label="">
                  <div className="who">
                    <Avatar name={t.name} size={32} />
                    <span>
                      <b>{t.name ?? 'Unknown'}</b>
                      <small className="mono">{t.account_number}</small>
                    </span>
                  </div>
                </td>
              )}
              <td data-label="Type">
                <b className="cell-title">{t.title}</b>
                <small className="muted block">
                  {kindLabel(t.kind)} · <span className="mono">{t.ref}</span>
                </small>
              </td>
              <td data-label="Amount" className={'num strong ' + (Number(t.amount_ngn) > 0 || Number(t.amount_usd) > 0 ? 'pos' : '')}>
                {txAmount(t.amount_ngn, t.amount_usd)}
              </td>
              <td data-label="Status">
                <StatusBadge status={t.status} />
              </td>
              <td data-label="When">{dt(t.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Transactions() {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState<'' | 'completed' | 'pending' | 'failed'>('');
  const [days, setDays] = useState('30');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<any>(null);
  const res = useRpc<any>('admin_transactions', { q, kind, status, days: Number(days), lim: 100, off: page * 100 });
  useEffect(() => setPage(0), [q, kind, status, days]);
  return (
    <>
      <PageHead title="Transactions" sub="Every money movement across Knock. Search by reference, name, account or bank details." />
      <div className="filters">
        <SearchBox value={q} onChange={setQ} placeholder="Reference, name, account…" />
        <Segmented
          value={status}
          onChange={setStatus}
          options={[
            ['', 'All'],
            ['completed', 'Done'],
            ['pending', 'Pending'],
            ['failed', 'Failed'],
          ]}
        />
        <select className="input select" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type">
          <option value="">All types</option>
          {(res.data?.kinds ?? []).map((k: string) => (
            <option key={k} value={k}>
              {kindLabel(k)}
            </option>
          ))}
        </select>
        <select className="input select" value={days} onChange={(e) => setDays(e.target.value)} aria-label="Period">
          <option value="1">Last 24 hours</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
          <option value="3650">All time</option>
        </select>
      </div>
      <Gate q={res}>
        {(d) => (
          <>
            <div className="sum-strip">
              <div>
                <span>Transactions</span>
                <b>{d.total.toLocaleString()}</b>
              </div>
              <div>
                <span>Net Naira (done)</span>
                <b>{naira(d.ngn, { sign: true })}</b>
              </div>
              <div>
                <span>Net dollars (done)</span>
                <b>{usd(d.usd, { sign: true })}</b>
              </div>
            </div>
            {d.rows.length === 0 ? <Empty icon="receipt" title="No transactions match" /> : <TxList rows={d.rows} onOpen={setOpen} />}
            <Pager page={page} setPage={setPage} total={d.total} size={100} />
          </>
        )}
      </Gate>
      {open && <TxSheet t={open} onClose={() => setOpen(null)} />}
    </>
  );
}

export function Withdrawals({ me: _me }: { me: Me }) {
  const [status, setStatus] = useState<'' | 'pending' | 'completed' | 'failed'>('pending');
  const [view, setView] = useState<'payouts' | 'addresses'>('payouts');
  const [open, setOpen] = useState<any>(null);
  const res = useRpc<any>('admin_withdrawals', { status });
  return (
    <>
      <PageHead title="Withdrawals" sub="Money leaving Knock to banks and crypto wallets, and newly saved payout addresses." />
      <div className="filters">
        <Segmented value={view} onChange={setView} options={[['payouts', 'Payouts'], ['addresses', 'Saved addresses']]} />
        {view === 'payouts' && (
          <Segmented
            value={status}
            onChange={setStatus}
            options={[
              ['pending', 'Pending'],
              ['completed', 'Done'],
              ['failed', 'Failed'],
              ['', 'All'],
            ]}
          />
        )}
      </div>
      <Gate q={res}>
        {(d) =>
          view === 'payouts' ? (
            d.rows.length === 0 ? (
              <Empty icon="check" title={status === 'pending' ? 'No payouts waiting' : 'Nothing here'} sub="Held payouts are in Holds review." />
            ) : (
              <TxList rows={d.rows} onOpen={setOpen} />
            )
          ) : d.addresses.length === 0 ? (
            <Empty icon="bank" title="No saved addresses yet" />
          ) : (
            <Card pad={false}>
              <div className="list">
                {d.addresses.map((a: any) => {
                  const cooling = Date.parse(a.active_at) > Date.now();
                  return (
                    <a key={a.id} className="list-row" href={`#/customers/${a.user_id}`}>
                      <span className="tx-icon">
                        <Icon name={a.kind === 'bank' ? 'bank' : 'dollar'} size={18} />
                      </span>
                      <span className="grow">
                        <b>
                          {a.name} · {a.label || (a.kind === 'bank' ? a.bank : `${a.asset} ${a.chain}`)}
                        </b>
                        <small className="mono">{a.kind === 'bank' ? `${a.bank} ${a.account} ${a.account_name ?? ''}` : a.address}</small>
                      </span>
                      <span className="right">
                        <small>added {ago(a.created_at)}</small>
                        {cooling ? <Badge tone="orange">Usable {ago(a.active_at)}</Badge> : <Badge tone="green">Active</Badge>}
                      </span>
                    </a>
                  );
                })}
              </div>
            </Card>
          )
        }
      </Gate>
      {open && <TxSheet t={open} onClose={() => setOpen(null)} />}
    </>
  );
}

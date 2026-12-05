import { useState } from 'react';
import { ago, kindLabel, naira, txAmount, usd } from '../lib/format';
import { Avatar, Bars, Card, Gate, PageHead, Segmented, Skeleton, Stat, StatusBadge, useRpc } from '../ui/kit';
import { Icon } from '../ui/Icon';

export function Overview() {
  const q = useRpc<any>('admin_overview');
  const [metric, setMetric] = useState<'ngn' | 'usd' | 'count' | 'signups'>('ngn');
  const hour = Number(new Date().toLocaleString('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', hour12: false }));
  return (
    <>
      <PageHead
        title={hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}
        sub="Here is what is happening on Knock right now."
        actions={
          <button className="btn sm ghost" onClick={q.reload} disabled={q.loading}>
            <Icon name="refresh" size={16} /> Refresh
          </button>
        }
      />
      <Gate q={q} skeleton={<Skeleton rows={8} />}>
        {(o) => {
          const attention = [
            { n: o.open_holds, label: o.open_holds === 1 ? 'Payment on hold' : 'Payments on hold', sub: 'Review and release or cancel', href: '#/holds', icon: 'hand', tone: 'warn' },
            { n: o.pending_adjustments, label: o.pending_adjustments === 1 ? 'Adjustment to approve' : 'Adjustments to approve', sub: 'Needs a second person', href: '#/adjustments', icon: 'scale', tone: 'warn' },
            { n: o.frozen, label: o.frozen === 1 ? 'Frozen account' : 'Frozen accounts', sub: `${o.staff_locked} frozen by Knock`, href: '#/security', icon: 'snow', tone: 'bad' },
            { n: o.pending_tx, label: o.pending_tx === 1 ? 'Pending transaction' : 'Pending transactions', sub: 'Waiting on a provider', href: '#/transactions', icon: 'clock', tone: '' },
          ].filter((x) => x.n > 0);
          return (
            <div className="stack lg">
              <div className="hero">
                <div className="hero-main">
                  <span className="hero-label">Customer money held</span>
                  <div className="hero-value">{naira(o.ngn_total)}</div>
                  <div className="hero-sub">
                    <b>{usd(o.usd_total)}</b> in dollar balances · {o.users.toLocaleString()} customers
                  </div>
                </div>
                <div className="hero-side">
                  <div>
                    <span>Last 24 hours</span>
                    <b>{naira(o.ngn_volume_24h, { short: true })}</b>
                    <small>{o.tx_24h} transactions</small>
                  </div>
                  <div>
                    <span>Dollar volume</span>
                    <b>{usd(o.usd_volume_24h)}</b>
                    <small>{o.failed_24h} failed</small>
                  </div>
                </div>
              </div>

              {attention.length > 0 ? (
                <div className="attention">
                  {attention.map((a) => (
                    <a key={a.label} className={'att ' + a.tone} href={a.href}>
                      <span className="att-icon">
                        <Icon name={a.icon} size={20} />
                      </span>
                      <span className="grow">
                        <b>
                          {a.n} {a.label.toLowerCase()}
                        </b>
                        <small>{a.sub}</small>
                      </span>
                      <Icon name="chevron" size={18} />
                    </a>
                  ))}
                </div>
              ) : (
                <div className="allclear">
                  <Icon name="check" size={18} /> Nothing needs a person right now.
                </div>
              )}

              <div className="grid g4">
                <Stat icon="users" label="New customers" value={o.users_24h} sub={`${o.users_7d} this week`} />
                <Stat icon="shield" label="Verified (Tier 2+)" value={(o.tiers['2'] ?? 0) + (o.tiers['3'] ?? 0)} sub={`${o.tiers['1'] ?? 0} on Tier 1 · ${o.tiers['3'] ?? 0} on Tier 3`} />
                <Stat icon="devices" label="Sign-ins today" value={o.logins_24h} sub={`${o.new_devices_24h} from new devices`} />
                <Stat icon="gift" label="Rewards paid" value={naira(o.rewards_total, { short: true })} sub="Welcome and referral" href="#/rewards" />
              </div>

              <div className="grid g2-1">
                <Card
                  title="Last 14 days"
                  actions={
                    <Segmented
                      value={metric}
                      onChange={setMetric}
                      options={[
                        ['ngn', '₦'],
                        ['usd', '$'],
                        ['count', 'Count'],
                        ['signups', 'Sign-ups'],
                      ]}
                    />
                  }
                >
                  <Bars
                    data={o.daily ?? []}
                    value={(d) => Number(d[metric] ?? 0)}
                    label={(d) => new Date(d.day + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}
                    format={(n) => (metric === 'ngn' ? naira(n) : metric === 'usd' ? usd(n) : metric === 'count' ? `${n} transactions` : `${n} sign-ups`)}
                    accent={metric === 'signups'}
                  />
                </Card>
                <Card title="What people did this week">
                  {o.kinds_7d.length === 0 ? (
                    <p className="muted">No activity yet.</p>
                  ) : (
                    <div className="mix">
                      {o.kinds_7d.slice(0, 7).map((k: any) => (
                        <div key={k.kind} className="mix-row">
                          <span className="grow">{kindLabel(k.kind)}</span>
                          <b>{k.count}</b>
                          <span className="mix-bar">
                            <span style={{ width: `${(k.count / o.kinds_7d[0].count) * 100}%` }} />
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>

              <Card title="Latest transactions" actions={<a href="#/transactions" className="link">See all</a>} pad={false}>
                <div className="list">
                  {o.recent.length === 0 && <p className="muted pad">No transactions yet.</p>}
                  {o.recent.map((t: any) => (
                    <a key={t.user_id + t.id} className="list-row" href={`#/customers/${t.user_id}`}>
                      <Avatar name={t.name} />
                      <span className="grow">
                        <b>{t.name ?? 'Unknown'}</b>
                        <small>
                          {kindLabel(t.kind)} · {ago(t.created_at)}
                        </small>
                      </span>
                      <span className="right">
                        <b className={Number(t.amount_ngn) > 0 || Number(t.amount_usd) > 0 ? 'pos' : ''}>{txAmount(t.amount_ngn, t.amount_usd)}</b>
                        <StatusBadge status={t.status} />
                      </span>
                    </a>
                  ))}
                </div>
              </Card>
            </div>
          );
        }}
      </Gate>
    </>
  );
}

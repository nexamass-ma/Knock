import { useState } from 'react';
import { can, Me } from '../App';
import { rpc } from '../lib/api';
import { ago, dt, kindLabel, naira, ruleLabel, txAmount, usd } from '../lib/format';
import { Icon } from '../ui/Icon';
import { ActionSheet, Avatar, Badge, Card, Empty, Gate, KV, PageHead, Segmented, StatusBadge, useRpc } from '../ui/kit';

export function Holds({ me }: { me: Me }) {
  const [status, setStatus] = useState<'open' | 'released' | 'cancelled' | ''>('open');
  const res = useRpc<any[]>('admin_holds', { status });
  const [act, setAct] = useState<{ h: any; kind: 'release' | 'cancel' } | null>(null);
  return (
    <>
      <PageHead title="Holds review" sub="Withdrawals the safety rules stopped. Check the customer, then release the payment or cancel it and return the money." />
      <div className="filters">
        <Segmented
          value={status}
          onChange={setStatus}
          options={[
            ['open', 'Waiting'],
            ['released', 'Released'],
            ['cancelled', 'Cancelled'],
            ['', 'All'],
          ]}
        />
      </div>
      <Gate q={res}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty icon="check" title={status === 'open' ? 'No payments on hold' : 'Nothing here'} sub="New holds appear here as soon as a rule stops a withdrawal." />
          ) : (
            <div className="cards">
              {rows.map((h) => {
                const details: [string, string][] = Array.isArray(h.details) ? h.details : [];
                return (
                  <Card key={h.id} className="hold">
                    <div className="hold-top">
                      <Avatar name={h.name} size={40} />
                      <div className="grow">
                        <a href={`#/customers/${h.user_id}`}>
                          <b>{h.name}</b>
                        </a>
                        <small className="muted block">
                          Tier {h.tier} · {kindLabel(h.kind)} · {ago(h.created_at)}
                        </small>
                      </div>
                      <StatusBadge status={h.status} />
                    </div>
                    <div className="hold-amount">{txAmount(h.amount_ngn, h.amount_usd)}</div>
                    <div className="badges">
                      {h.rules.map((r: string) => (
                        <Badge key={r} tone="orange">
                          {ruleLabel(r)}
                        </Badge>
                      ))}
                      {h.frozen_at && <Badge tone="red">Account frozen</Badge>}
                    </div>
                    {details.length > 0 && <KV rows={details.slice(0, 4).map(([k, v]) => [k, <span className="mono wrap">{String(v)}</span>])} />}
                    {h.status === 'open' && can(me, 'holds') && (
                      <div className="row2">
                        <button className="btn sm ghost danger-text" onClick={() => setAct({ h, kind: 'cancel' })}>
                          Cancel and refund
                        </button>
                        <button className="btn sm primary" onClick={() => setAct({ h, kind: 'release' })}>
                          Release payment
                        </button>
                      </div>
                    )}
                    {h.status !== 'open' && <small className="muted">Decided {dt(h.resolved_at)}</small>}
                  </Card>
                );
              })}
            </div>
          )
        }
      </Gate>
      {act && (
        <ActionSheet
          title={act.kind === 'release' ? 'Release this payment?' : 'Cancel and refund?'}
          tone={act.kind === 'release' ? 'primary' : 'danger'}
          confirm={act.kind === 'release' ? `Release ${txAmount(-Math.abs(act.h.amount_ngn), act.h.amount_usd ? -Math.abs(act.h.amount_usd) : null).replace('−', '')}` : 'Cancel payment'}
          body={
            act.kind === 'release'
              ? 'The payment goes ahead and the customer is told. Only release after you have checked it is really them (call, ID, or known destination).'
              : 'The payment is stopped and the money goes back to the customer balance. The customer is told.'
          }
          onRun={(r) => rpc(act.kind === 'release' ? 'admin_release_hold' : 'admin_cancel_hold', { flag_id: act.h.id, reason: r })}
          onClose={() => setAct(null)}
          onDone={res.reload}
        />
      )}
    </>
  );
}

export function Adjustments({ me }: { me: Me }) {
  const [status, setStatus] = useState<'pending' | 'applied' | 'rejected' | ''>('pending');
  const res = useRpc<any[]>('admin_adjustments', { status });
  const [act, setAct] = useState<{ a: any; approve: boolean } | null>(null);
  return (
    <>
      <PageHead title="Adjustments" sub="Manual balance changes. One person requests from the customer page, a different admin approves. Nothing moves until then." />
      <div className="filters">
        <Segmented
          value={status}
          onChange={setStatus}
          options={[
            ['pending', 'To approve'],
            ['applied', 'Applied'],
            ['rejected', 'Rejected'],
            ['', 'All'],
          ]}
        />
      </div>
      <Gate q={res}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty icon="scale" title={status === 'pending' ? 'Nothing to approve' : 'Nothing here'} sub="Request an adjustment from a customer's page." />
          ) : (
            <div className="cards">
              {rows.map((a) => {
                const mine = a.requested_by === me.staff?.id;
                return (
                  <Card key={a.id}>
                    <div className="hold-top">
                      <Avatar name={a.name} size={40} />
                      <div className="grow">
                        <a href={`#/customers/${a.user_id}`}>
                          <b>{a.name}</b>
                        </a>
                        <small className="muted block">
                          Requested by {a.requested_email} · {ago(a.requested_at)}
                        </small>
                      </div>
                      <StatusBadge status={a.status} />
                    </div>
                    <div className={'hold-amount ' + (a.amount > 0 ? 'pos' : '')}>{a.currency === 'NGN' ? naira(a.amount, { sign: true }) : usd(a.amount, { sign: true })}</div>
                    <p>{a.reason}</p>
                    {a.status === 'pending' &&
                      (can(me, 'adjust_approve') && !mine ? (
                        <div className="row2">
                          <button className="btn sm ghost danger-text" onClick={() => setAct({ a, approve: false })}>
                            Reject
                          </button>
                          <button className="btn sm primary" onClick={() => setAct({ a, approve: true })}>
                            Approve
                          </button>
                        </div>
                      ) : (
                        <small className="muted">{mine ? 'Waiting for another admin to approve.' : 'An admin or owner approves this.'}</small>
                      ))}
                    {a.status !== 'pending' && (
                      <small className="muted">
                        {a.status === 'applied' ? 'Approved' : 'Rejected'} by {a.decided_email} · {dt(a.decided_at)}
                        {a.decision_note ? ` · ${a.decision_note}` : ''}
                      </small>
                    )}
                  </Card>
                );
              })}
            </div>
          )
        }
      </Gate>
      {act && (
        <ActionSheet
          title={act.approve ? 'Approve and move the money?' : 'Reject this adjustment?'}
          tone={act.approve ? 'primary' : 'danger'}
          confirm={act.approve ? 'Approve' : 'Reject'}
          body={act.approve ? 'The balance changes now and the customer sees it in their history with the reason.' : 'Nothing moves. The requester can see your note.'}
          onRun={(r) => rpc('admin_decide_adjustment', { adj_id: act.a.id, approve: act.approve, note: r })}
          onClose={() => setAct(null)}
          onDone={res.reload}
        />
      )}
    </>
  );
}

export function Security() {
  const res = useRpc<any>('admin_security_activity');
  const [tab, setTab] = useState<'logins' | 'frozen' | 'ips'>('logins');
  return (
    <>
      <PageHead title="Security activity" sub="Sign-ins across Knock, frozen accounts and IP addresses shared by several customers." />
      <Gate q={res}>
        {(d) => (
          <>
            <div className="filters">
              <Segmented
                value={tab}
                onChange={setTab}
                options={[
                  ['logins', 'Sign-ins'],
                  ['frozen', 'Frozen', d.frozen.length],
                  ['ips', 'Shared IPs', d.shared_ips.length],
                ]}
              />
            </div>
            {tab === 'logins' &&
              (d.logins.length === 0 ? (
                <Empty icon="key" title="No sign-ins yet" />
              ) : (
                <Card pad={false}>
                  <div className="list">
                    {d.logins.map((l: any) => (
                      <a key={l.id} className="list-row" href={`#/customers/${l.user_id}`}>
                        <Avatar name={l.name} size={32} />
                        <span className="grow">
                          <b>{l.name}</b>
                          <small>
                            {l.label ?? 'Unknown device'} · {l.method} · IP {l.ip ?? '—'}
                          </small>
                        </span>
                        <span className="right">
                          <small>{ago(l.created_at)}</small>
                          {l.new_device && <Badge tone="orange">New device</Badge>}
                        </span>
                      </a>
                    ))}
                  </div>
                </Card>
              ))}
            {tab === 'frozen' &&
              (d.frozen.length === 0 ? (
                <Empty icon="snow" title="No frozen accounts" />
              ) : (
                <Card pad={false}>
                  <div className="list">
                    {d.frozen.map((f: any) => (
                      <a key={f.id} className="list-row" href={`#/customers/${f.id}`}>
                        <Avatar name={f.name} size={32} />
                        <span className="grow">
                          <b>{f.name}</b>
                          <small>{f.lock_reason ?? f.frozen_reason ?? 'No reason given'}</small>
                        </span>
                        <span className="right">
                          <small>{ago(f.frozen_at)}</small>
                          {f.lock_reason ? <Badge tone="red">By Knock{f.locked_by ? ` · ${f.locked_by}` : ''}</Badge> : <Badge tone="blue">By customer</Badge>}
                        </span>
                      </a>
                    ))}
                  </div>
                </Card>
              ))}
            {tab === 'ips' &&
              (d.shared_ips.length === 0 ? (
                <Empty icon="check" title="No shared IP addresses" sub="An IP used by several customers can mean one person with many accounts, or just a shared network." />
              ) : (
                <Card pad={false}>
                  <div className="list">
                    {d.shared_ips.map((x: any) => (
                      <div key={x.ip} className="list-row">
                        <span className="tx-icon warn">
                          <Icon name="wifi" size={18} />
                        </span>
                        <span className="grow">
                          <b className="mono">{x.ip}</b>
                          <small>Last used {ago(x.last_at)}</small>
                        </span>
                        <Badge tone="orange">{x.users} customers</Badge>
                      </div>
                    ))}
                  </div>
                </Card>
              ))}
          </>
        )}
      </Gate>
    </>
  );
}

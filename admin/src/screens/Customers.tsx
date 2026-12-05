import { useEffect, useState } from 'react';
import { can, Me } from '../App';
import { rpc } from '../lib/api';
import { ago, day, dt, kindLabel, naira, ruleLabel, txAmount, usd } from '../lib/format';
import { Icon } from '../ui/Icon';
import { ActionSheet, Avatar, Badge, Card, Empty, Field, Gate, KV, PageHead, SearchBox, Segmented, Skeleton, StatusBadge, useRpc, useToast } from '../ui/kit';
import { TxSheet } from './Money';

export function Customers() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'' | 'active' | 'frozen' | 'held'>('');
  const [tier, setTier] = useState<string>('');
  const [page, setPage] = useState(0);
  const res = useRpc<any>('admin_users', { q, status, tier: tier ? Number(tier) : null, lim: 50, off: page * 50 });
  useEffect(() => setPage(0), [q, status, tier]);
  return (
    <>
      <PageHead title="Customers" sub="Search by name, phone, Knock account number or referral code." />
      <div className="filters">
        <SearchBox value={q} onChange={setQ} placeholder="Search customers" />
        <Segmented
          value={status}
          onChange={setStatus}
          options={[
            ['', 'All'],
            ['active', 'Active'],
            ['held', 'On hold'],
            ['frozen', 'Frozen'],
          ]}
        />
        <select className="input select" value={tier} onChange={(e) => setTier(e.target.value)} aria-label="Tier">
          <option value="">All tiers</option>
          <option value="1">Tier 1</option>
          <option value="2">Tier 2</option>
          <option value="3">Tier 3</option>
        </select>
      </div>
      <Gate q={res}>
        {(d) =>
          d.rows.length === 0 ? (
            <Empty icon="search" title="No customers found" sub={q ? 'Try a different search.' : 'Customers appear here when they sign up.'} />
          ) : (
            <>
              <div className="muted small count">{d.total.toLocaleString()} customers</div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>Account</th>
                      <th>Tier</th>
                      <th className="num">Naira</th>
                      <th className="num">Dollars</th>
                      <th>Last sign-in</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.rows.map((u: any) => (
                      <tr key={u.id} onClick={() => (location.hash = `#/customers/${u.id}`)}>
                        <td data-label="">
                          <div className="who">
                            <Avatar name={u.name} />
                            <span>
                              <b>{u.name}</b>
                              <small>{u.phone || '—'} · joined {day(u.created_at)}</small>
                            </span>
                          </div>
                        </td>
                        <td data-label="Account" className="mono">{u.account_number}</td>
                        <td data-label="Tier">Tier {u.tier}</td>
                        <td data-label="Naira" className="num">{naira(u.balance_ngn)}</td>
                        <td data-label="Dollars" className="num">{usd(u.balance_usd)}</td>
                        <td data-label="Last sign-in">{ago(u.last_login)}</td>
                        <td data-label="Status">
                          <CustomerStatus u={u} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pager page={page} setPage={setPage} total={d.total} size={50} />
            </>
          )
        }
      </Gate>
    </>
  );
}

export function Pager({ page, setPage, total, size }: { page: number; setPage: (n: number) => void; total: number; size: number }) {
  if (total <= size) return null;
  return (
    <div className="pager">
      <button className="btn sm ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>
        Previous
      </button>
      <span className="muted small">
        {page * size + 1}–{Math.min(total, (page + 1) * size)} of {total}
      </span>
      <button className="btn sm ghost" disabled={(page + 1) * size >= total} onClick={() => setPage(page + 1)}>
        Next
      </button>
    </div>
  );
}

function CustomerStatus({ u }: { u: any }) {
  return (
    <span className="badges">
      {u.staff_locked ? <Badge tone="red">Frozen by Knock</Badge> : u.frozen_at ? <Badge tone="blue">Frozen by customer</Badge> : <Badge tone="green">Active</Badge>}
      {u.open_holds > 0 && <Badge tone="orange">{u.open_holds} on hold</Badge>}
      {u.is_staff && <Badge tone="dark">Staff</Badge>}
    </span>
  );
}

type Act = null | 'freeze' | 'unfreeze' | 'signout' | 'tier' | 'adjust' | { removeAddress: any };

export function Customer({ id, me }: { id: string; me: Me }) {
  const q = useRpc<any>('admin_user', { u: id });
  const [authInfo, setAuthInfo] = useState<any>(null);
  const [tab, setTab] = useState<'activity' | 'security' | 'money' | 'notes'>('activity');
  const [act, setAct] = useState<Act>(null);
  const [tx, setTx] = useState<any>(null);
  useEffect(() => {
    rpc('admin_user_auth', { u: id }).then(setAuthInfo, () => setAuthInfo(false));
  }, [id]);

  return (
    <>
      <a className="back" href="#/customers">
        <Icon name="back" size={18} /> Customers
      </a>
      <Gate q={q} skeleton={<Skeleton rows={8} />}>
        {(d) => {
          const p = d.profile;
          const openHolds = d.holds.filter((h: any) => h.status === 'open');
          return (
            <div className="stack lg">
              <div className="profile-head">
                <Avatar name={p.name} size={64} />
                <div className="grow">
                  <h1>{p.name}</h1>
                  <div className="muted">
                    Knock account <span className="mono">{p.account_number}</span> · Tier {p.tier} · joined {day(p.created_at)}
                  </div>
                  <div className="badges">
                    <CustomerStatus u={{ ...p, staff_locked: !!d.lock, open_holds: openHolds.length }} />
                    {authInfo?.has_2fa && <Badge tone="green">2-step on</Badge>}
                    {p.whitelist_only && <Badge>Saved accounts only</Badge>}
                  </div>
                </div>
              </div>

              {d.lock && (
                <div className="notice bad">
                  <Icon name="snow" size={20} />
                  <div>
                    <b>Frozen by Knock {ago(d.lock.locked_at)}</b>
                    <p>{d.lock.reason}. The customer cannot unfreeze it themselves.</p>
                  </div>
                </div>
              )}
              {!d.lock && p.frozen_at && (
                <div className="notice info">
                  <Icon name="snow" size={20} />
                  <div>
                    <b>The customer froze this account {ago(p.frozen_at)}</b>
                    <p>{p.frozen_reason || 'No reason given.'} They can unfreeze it with their password.</p>
                  </div>
                </div>
              )}

              <div className="grid g3 balances">
                <div className="balance">
                  <span>Naira balance</span>
                  <b>{naira(d.wallet?.ngn)}</b>
                </div>
                <div className="balance">
                  <span>Dollar balance</span>
                  <b>{usd(d.wallet?.usd)}</b>
                </div>
                <div className="balance">
                  <span>Last activity</span>
                  <b className="sm">{ago(d.wallet?.updated_at)}</b>
                </div>
              </div>

              <div className="actions-row">
                {can(me, 'freeze') &&
                  (p.frozen_at ? (
                    <button className="chip-btn" onClick={() => setAct('unfreeze')}>
                      <Icon name="snow" size={18} /> Unfreeze
                    </button>
                  ) : (
                    <button className="chip-btn danger" onClick={() => setAct('freeze')}>
                      <Icon name="snow" size={18} /> Freeze
                    </button>
                  ))}
                {can(me, 'devices') && (
                  <button className="chip-btn" onClick={() => setAct('signout')}>
                    <Icon name="logout" size={18} /> Sign out everywhere
                  </button>
                )}
                {can(me, 'kyc') && (
                  <button className="chip-btn" onClick={() => setAct('tier')}>
                    <Icon name="shield" size={18} /> Change tier
                  </button>
                )}
                {can(me, 'adjust_request') && (
                  <button className="chip-btn" onClick={() => setAct('adjust')}>
                    <Icon name="scale" size={18} /> Adjust balance
                  </button>
                )}
                {openHolds.length > 0 && (
                  <a className="chip-btn warn" href="#/holds">
                    <Icon name="hand" size={18} /> {openHolds.length} on hold
                  </a>
                )}
              </div>

              <div className="grid g2-1 top">
                <div className="stack">
                  <Segmented
                    value={tab}
                    onChange={setTab}
                    options={[
                      ['activity', 'Transactions', d.transactions.length],
                      ['security', 'Security'],
                      ['money', 'Rewards & adjustments'],
                      ['notes', 'Notes', d.notes.length],
                    ]}
                  />
                  {tab === 'activity' && (
                    <Card pad={false}>
                      {d.transactions.length === 0 ? (
                        <Empty icon="receipt" title="No transactions yet" />
                      ) : (
                        <div className="list">
                          {d.transactions.map((t: any) => (
                            <button key={t.id} className="list-row" onClick={() => setTx({ ...t, name: p.name, user_id: p.id })}>
                              <span className={'tx-icon ' + (Number(t.amount_ngn) > 0 || Number(t.amount_usd) > 0 ? 'in' : 'out')}>
                                <Icon name={Number(t.amount_ngn) > 0 || Number(t.amount_usd) > 0 ? 'arrowDownLeft' : 'arrowUpRight'} size={18} />
                              </span>
                              <span className="grow">
                                <b>{t.title}</b>
                                <small>
                                  {kindLabel(t.kind)} · {dt(t.created_at)}
                                </small>
                              </span>
                              <span className="right">
                                <b className={Number(t.amount_ngn) > 0 || Number(t.amount_usd) > 0 ? 'pos' : ''}>{txAmount(t.amount_ngn, t.amount_usd)}</b>
                                <StatusBadge status={t.status} />
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </Card>
                  )}
                  {tab === 'security' && <SecurityTab d={d} me={me} onRemove={(a) => setAct({ removeAddress: a })} />}
                  {tab === 'money' && <MoneyTab d={d} />}
                  {tab === 'notes' && <NotesTab d={d} me={me} id={id} onSaved={q.reload} />}
                </div>
                <div className="stack">
                  <Card title="Details">
                    <KV
                      rows={[
                        ['Phone', p.phone],
                        ['Email', authInfo === null ? '…' : authInfo ? authInfo.email : <span className="muted">After Monday's SQL step</span>],
                        ['Last sign-in', ago(authInfo?.last_sign_in_at ?? p.last_login)],
                        ['Referral code', <span className="mono">{p.referral_code}</span>],
                        ['Referred by', p.referred_by ? <a href={`#/customers/${p.referred_by}`}>{p.referred_by_name}</a> : '—'],
                        ['Referred', `${d.referrals.length} people`],
                        ['Customer id', <span className="mono small">{p.id}</span>],
                      ]}
                    />
                  </Card>
                  {d.audit.length > 0 && (
                    <Card title="Staff history">
                      <div className="timeline">
                        {d.audit.slice(0, 8).map((a: any) => (
                          <div key={a.id}>
                            <b>{a.action.split('.')[1]?.replace(/_/g, ' ')}</b>
                            <small>
                              {a.staff_email} · {ago(a.at)}
                            </small>
                            {a.reason && <p>{a.reason}</p>}
                          </div>
                        ))}
                      </div>
                    </Card>
                  )}
                </div>
              </div>

              {act === 'freeze' && (
                <ActionSheet title={`Freeze ${p.name}?`} tone="danger" confirm="Freeze account" body="No money can leave the account and all devices are signed out. Money can still come in. Only staff can unfreeze it." onRun={(r) => rpc('admin_freeze', { u: id, reason: r })} onClose={() => setAct(null)} onDone={q.reload} />
              )}
              {act === 'unfreeze' && (
                <ActionSheet title={`Unfreeze ${p.name}?`} confirm="Unfreeze account" body="The customer can send and withdraw again." onRun={(r) => rpc('admin_unfreeze', { u: id, reason: r })} onClose={() => setAct(null)} onDone={q.reload} />
              )}
              {act === 'signout' && (
                <ActionSheet title="Sign out every device?" confirm="Sign out everywhere" body="Each device leaves within a minute. The customer can sign in again with their password." onRun={(r) => rpc('admin_signout_devices', { u: id, reason: r })} onClose={() => setAct(null)} onDone={q.reload} />
              )}
              {act === 'tier' && <TierSheet p={p} onClose={() => setAct(null)} onDone={q.reload} />}
              {act === 'adjust' && <AdjustSheet p={p} onClose={() => setAct(null)} onDone={q.reload} />}
              {act && typeof act === 'object' && 'removeAddress' in act && (
                <ActionSheet title="Remove this saved address?" tone="danger" confirm="Remove address" body={`${act.removeAddress.label || ''} ${act.removeAddress.address ?? act.removeAddress.account}. The customer is told.`} onRun={(r) => rpc('admin_remove_address', { address_id: act.removeAddress.id, reason: r })} onClose={() => setAct(null)} onDone={q.reload} />
              )}
              {tx && <TxSheet t={tx} onClose={() => setTx(null)} />}
            </div>
          );
        }}
      </Gate>
    </>
  );
}

function SecurityTab({ d, me, onRemove }: { d: any; me: Me; onRemove: (a: any) => void }) {
  return (
    <div className="stack">
      <Card title="Devices" pad={false}>
        {d.devices.length === 0 ? (
          <Empty icon="devices" title="No devices recorded" />
        ) : (
          <div className="list">
            {d.devices.map((x: any) => (
              <div key={x.device_id} className="list-row">
                <span className="tx-icon">
                  <Icon name="devices" size={18} />
                </span>
                <span className="grow">
                  <b>{x.label}</b>
                  <small>
                    IP {x.ip ?? '—'} · first seen {day(x.first_seen)}
                  </small>
                </span>
                <span className="right">
                  <small>{ago(x.last_seen)}</small>
                  {x.revoked_at ? <Badge tone="red">Signed out</Badge> : <Badge tone="green">Active</Badge>}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card title="Recent sign-ins" pad={false}>
        {d.logins.length === 0 ? (
          <Empty icon="key" title="No sign-ins recorded" />
        ) : (
          <div className="list">
            {d.logins.slice(0, 12).map((x: any) => (
              <div key={x.id} className="list-row">
                <span className="grow">
                  <b>{x.label ?? 'Unknown device'}</b>
                  <small>
                    {x.method} · IP {x.ip ?? '—'}
                  </small>
                </span>
                <span className="right">
                  <small>{dt(x.created_at)}</small>
                  {x.new_device && <Badge tone="orange">New device</Badge>}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card title="Saved withdrawal addresses" pad={false}>
        {d.addresses.length === 0 ? (
          <Empty icon="bank" title="No saved addresses" />
        ) : (
          <div className="list">
            {d.addresses.map((a: any) => (
              <div key={a.id} className="list-row">
                <span className="tx-icon">
                  <Icon name={a.kind === 'bank' ? 'bank' : 'dollar'} size={18} />
                </span>
                <span className="grow">
                  <b>{a.label || (a.kind === 'bank' ? a.bank : `${a.asset} on ${a.chain}`)}</b>
                  <small className="mono">{a.kind === 'bank' ? `${a.bank} ${a.account} · ${a.account_name ?? ''}` : a.address}</small>
                </span>
                <span className="right">
                  {a.removed_at ? <Badge>Removed</Badge> : Date.parse(a.active_at) > Date.now() ? <Badge tone="orange">Usable {ago(a.active_at)}</Badge> : <Badge tone="green">Active</Badge>}
                  {!a.removed_at && can(me, 'freeze') && (
                    <button className="link danger small" onClick={() => onRemove(a)}>
                      Remove
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
      {d.holds.length > 0 && (
        <Card title="Holds" pad={false}>
          <div className="list">
            {d.holds.map((h: any) => (
              <div key={h.id} className="list-row">
                <span className="grow">
                  <b>{txAmount(h.amount_ngn, h.amount_usd)}</b>
                  <small>{h.rules.map(ruleLabel).join(', ')}</small>
                </span>
                <span className="right">
                  <small>{dt(h.created_at)}</small>
                  <StatusBadge status={h.status} />
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

function MoneyTab({ d }: { d: any }) {
  return (
    <div className="stack">
      <Card title="Balance adjustments" pad={false}>
        {d.adjustments.length === 0 ? (
          <Empty icon="scale" title="No adjustments" />
        ) : (
          <div className="list">
            {d.adjustments.map((a: any) => (
              <div key={a.id} className="list-row">
                <span className="grow">
                  <b>{a.currency === 'NGN' ? naira(a.amount, { sign: true }) : usd(a.amount, { sign: true })}</b>
                  <small>
                    {a.reason} · by {a.requested_email}
                  </small>
                </span>
                <StatusBadge status={a.status} />
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card title="Rewards" pad={false}>
        {d.rewards.length === 0 ? (
          <Empty icon="gift" title="No rewards yet" />
        ) : (
          <div className="list">
            {d.rewards.map((r: any) => (
              <div key={r.id} className="list-row">
                <span className="grow">
                  <b>{naira(r.amount)}</b>
                  <small>{r.note}</small>
                </span>
                <small>{day(r.created_at)}</small>
              </div>
            ))}
          </div>
        )}
      </Card>
      {d.referrals.length > 0 && (
        <Card title={`Referred ${d.referrals.length} people`} pad={false}>
          <div className="list">
            {d.referrals.map((r: any) => (
              <a key={r.id} className="list-row" href={`#/customers/${r.id}`}>
                <Avatar name={r.name} size={30} />
                <span className="grow">
                  <b>{r.name}</b>
                </span>
                <small>{day(r.created_at)}</small>
              </a>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

function NotesTab({ d, me, id, onSaved }: { d: any; me: Me; id: string; onSaved: () => void }) {
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const save = async () => {
    setBusy(true);
    try {
      await rpc('admin_add_note', { u: id, body });
      setBody('');
      toast('Note saved');
      onSaved();
    } catch (e: any) {
      toast(e.message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      {can(me, 'note') && (
        <div className="stack">
          <textarea className="input" rows={3} placeholder="Add a note for other staff (customers never see notes)" value={body} onChange={(e) => setBody(e.target.value)} />
          <button className="btn primary sm self-end" disabled={busy || body.trim().length < 2} onClick={save}>
            Save note
          </button>
        </div>
      )}
      <div className="timeline">
        {d.notes.length === 0 && <p className="muted">No notes yet.</p>}
        {d.notes.map((n: any) => (
          <div key={n.id}>
            <b>{n.staff_email}</b>
            <small>{dt(n.created_at)}</small>
            <p>{n.body}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

function TierSheet({ p, onClose, onDone }: { p: any; onClose: () => void; onDone: () => void }) {
  const [tier, setTier] = useState(String(p.tier));
  return (
    <ActionSheet title="Change tier" confirm={`Set to Tier ${tier}`} body="Tier sets the daily limits. Only change it after checking the customer's ID." onRun={(r) => rpc('admin_set_tier', { u: p.id, new_tier: Number(tier), reason: r })} onClose={onClose} onDone={onDone}>
      <Segmented
        value={tier}
        onChange={setTier}
        options={[
          ['1', 'Tier 1'],
          ['2', 'Tier 2'],
          ['3', 'Tier 3'],
        ]}
      />
    </ActionSheet>
  );
}

function AdjustSheet({ p, onClose, onDone }: { p: any; onClose: () => void; onDone: () => void }) {
  const [cur, setCur] = useState<'NGN' | 'USD'>('NGN');
  const [dir, setDir] = useState<'credit' | 'debit'>('credit');
  const [amt, setAmt] = useState('');
  const n = Number(amt.replace(/,/g, '')) || 0;
  return (
    <ActionSheet
      title="Adjust balance"
      confirm="Send for approval"
      body="Another admin must approve before money moves. The customer sees it in their history with your reason."
      onRun={(r) => rpc('admin_request_adjustment', { u: p.id, currency: cur, amount: dir === 'credit' ? n : -n, reason: r })}
      onClose={onClose}
      onDone={onDone}
    >
      <div className="row2">
        <Segmented value={dir} onChange={setDir} options={[['credit', 'Add money'], ['debit', 'Take money']]} />
        <Segmented value={cur} onChange={setCur} options={[['NGN', '₦ Naira'], ['USD', '$ Dollars']]} />
      </div>
      <Field label="Amount">
        <input className="input big" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="0" />
      </Field>
    </ActionSheet>
  );
}

import { useEffect, useState } from 'react';
import { can, Me } from '../App';
import { ApiError, readConfig, rpc, toApiError } from '../lib/api';
import { actionLabel, ago, day, dt, naira, ROLES } from '../lib/format';
import { Icon } from '../ui/Icon';
import { ActionSheet, Avatar, Badge, Card, Empty, ErrorBox, Field, Gate, PageHead, SearchBox, Segmented, Skeleton, Stat, useRpc } from '../ui/kit';

export function Rewards() {
  const res = useRpc<any>('admin_rewards');
  return (
    <>
      <PageHead title="Referrals & rewards" sub="₦100 welcome bonus on the first trade, ₦5,000 to the referrer when a friend passes $500 in trades." />
      <Gate q={res}>
        {(d) => (
          <div className="stack lg">
            <div className="grid g4">
              <Stat icon="gift" label="Total paid" value={naira(d.total)} />
              <Stat icon="sparkle" label="Welcome bonuses" value={d.by_kind.welcome?.count ?? 0} sub={naira(d.by_kind.welcome?.amount ?? 0)} />
              <Stat icon="users" label="Referral rewards" value={d.by_kind.referral?.count ?? 0} sub={naira(d.by_kind.referral?.amount ?? 0)} />
              <Stat icon="share" label="Customers who joined by referral" value={d.referred_users} />
            </div>
            <div className="grid g2">
              <Card title="Top referrers" pad={false}>
                {d.top.length === 0 ? (
                  <Empty icon="users" title="No referrals yet" />
                ) : (
                  <div className="list">
                    {d.top.map((t: any, i: number) => (
                      <a key={t.id} className="list-row" href={`#/customers/${t.id}`}>
                        <span className="rank">{i + 1}</span>
                        <Avatar name={t.name} size={32} />
                        <span className="grow">
                          <b>{t.name}</b>
                          <small className="mono">{t.referral_code}</small>
                        </span>
                        <span className="right">
                          <b>{t.referred} joined</b>
                          <small>{naira(t.earned)} earned</small>
                        </span>
                      </a>
                    ))}
                  </div>
                )}
              </Card>
              <Card title="Latest rewards" pad={false}>
                {d.rows.length === 0 ? (
                  <Empty icon="gift" title="No rewards yet" />
                ) : (
                  <div className="list">
                    {d.rows.slice(0, 30).map((r: any) => (
                      <a key={r.id} className="list-row" href={`#/customers/${r.user_id}`}>
                        <span className={'tx-icon ' + (r.kind === 'referral' ? 'in' : 'lime')}>
                          <Icon name={r.kind === 'referral' ? 'users' : 'gift'} size={18} />
                        </span>
                        <span className="grow">
                          <b>{r.name}</b>
                          <small>{r.note}</small>
                        </span>
                        <span className="right">
                          <b className="pos">{naira(r.amount, { sign: true })}</b>
                          <small>{day(r.created_at)}</small>
                        </span>
                      </a>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}
      </Gate>
    </>
  );
}

const CONFIG_GROUPS: [string, string[]][] = [
  ['Rates', ['spread_pct']],
  ['Fees', ['fee_withdrawal_ngn', 'fee_usd_send']],
  ['Daily limits', ['tier1_daily_ngn', 'tier2_daily_ngn', 'tier3_daily_ngn']],
  ['Safety', ['hold_large_amount_ngn', 'maintenance']],
];
const CONFIG_LABEL: Record<string, string> = {
  spread_pct: 'Rate margin (%)', fee_withdrawal_ngn: 'Bank withdrawal fee (₦)', fee_usd_send: 'Crypto send fee ($)', tier1_daily_ngn: 'Tier 1 (₦ a day)',
  tier2_daily_ngn: 'Tier 2 (₦ a day)', tier3_daily_ngn: 'Tier 3 (₦ a day)', hold_large_amount_ngn: 'Hold withdrawals from (₦)', maintenance: 'Maintenance banner',
};

export function Settings({ me }: { me: Me }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [edit, setEdit] = useState<any>(null);
  const [val, setVal] = useState('');
  const load = () => readConfig().then(setRows, (e) => setErr(toApiError(e)));
  useEffect(() => {
    load();
  }, []);
  const editable = can(me, 'config');
  return (
    <>
      <PageHead title="Rates, fees & limits" sub="Business settings in one place. Every change is logged with who made it and why." />
      <div className="notice info">
        <Icon name="help" size={20} />
        <div>
          <b>Live market rates come from CoinGecko every minute.</b>
          <p>Knock's price is the market rate plus or minus the margin below. The customer app still uses its built-in values until it is switched to read these settings (next step after provider keys arrive).</p>
        </div>
      </div>
      {err && <ErrorBox error={err} onRetry={load} />}
      {!rows && !err && <Skeleton />}
      {rows && (
        <div className="grid g2">
          {CONFIG_GROUPS.map(([g, keys]) => (
            <Card key={g} title={g} pad={false}>
              <div className="list">
                {keys
                  .map((k) => rows.find((r) => r.key === k))
                  .filter(Boolean)
                  .map((r: any) => (
                    <div key={r.key} className="list-row">
                      <span className="grow">
                        <b>{CONFIG_LABEL[r.key] ?? r.key}</b>
                        <small>{r.note}</small>
                        {r.updated_by && (
                          <small className="muted">
                            Changed by {r.updated_by} · {ago(r.updated_at)}
                          </small>
                        )}
                      </span>
                      <span className="right">
                        <b className="cfg-val">{typeof r.value === 'boolean' ? (r.value ? 'On' : 'Off') : typeof r.value === 'number' && r.key.includes('ngn') ? naira(r.value) : String(r.value)}</b>
                        {editable && (
                          <button className="link small" onClick={() => (setEdit(r), setVal(String(r.value)))}>
                            Change
                          </button>
                        )}
                      </span>
                    </div>
                  ))}
              </div>
            </Card>
          ))}
        </div>
      )}
      {edit && (
        <ActionSheet
          title={`Change ${CONFIG_LABEL[edit.key] ?? edit.key}`}
          confirm="Save change"
          body={edit.note}
          onRun={(r) => rpc('admin_config_set', { k: edit.key, v: typeof edit.value === 'boolean' ? val === 'true' : Number(val), reason: r })}
          onClose={() => setEdit(null)}
          onDone={load}
        >
          {typeof edit.value === 'boolean' ? (
            <Segmented value={val} onChange={setVal} options={[['false', 'Off'], ['true', 'On']]} />
          ) : (
            <Field label="New value" hint={`Now: ${String(edit.value)}`}>
              <input className="input big" inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value.replace(/[^\d.]/g, ''))} />
            </Field>
          )}
        </ActionSheet>
      )}
    </>
  );
}

export function Providers() {
  const items = [
    { name: 'Daya', what: 'Naira ⇄ USDT/USDC: crypto addresses, buy and sell, crypto sends', status: 'Sandbox · waiting for API keys', tone: 'orange' as const, note: 'Daya’s own dashboard is the place for deposits, payouts and settlement. Knock shows the results in Transactions.' },
    { name: '9PSB', what: 'Naira accounts, bank transfers in and out', status: 'Sandbox · waiting for API keys', tone: 'orange' as const, note: 'Use the 9PSB portal for settlement and statements. Knock shows each customer’s Naira movements here.' },
    { name: 'Supabase', what: 'Sign-in, customer data, ledger', status: 'Live', tone: 'green' as const, note: 'Project “knock”. Database backups and logs are in the Supabase dashboard.' },
    { name: 'CoinGecko', what: 'Live USDT/USDC to Naira market rate', status: 'Live', tone: 'green' as const, note: 'Read every 60 seconds by the customer app. Falls back to set rates if it is down.' },
  ];
  return (
    <>
      <PageHead title="Providers" sub="Who moves the money behind Knock. Knock does not copy their dashboards; this page shows status and where to look." />
      <div className="cards">
        {items.map((p) => (
          <Card key={p.name}>
            <div className="hold-top">
              <span className="prov-logo">{p.name[0]}</span>
              <div className="grow">
                <b>{p.name}</b>
                <small className="muted block">{p.what}</small>
              </div>
              <Badge tone={p.tone}>{p.status}</Badge>
            </div>
            <p className="muted">{p.note}</p>
          </Card>
        ))}
      </div>
    </>
  );
}

export function Audit() {
  const [q, setQ] = useState('');
  const res = useRpc<any[]>('admin_audit', { q, lim: 300 });
  return (
    <>
      <PageHead title="Audit log" sub="Every staff action, newest first. It cannot be edited or deleted from Knock Admin." />
      <div className="filters">
        <SearchBox value={q} onChange={setQ} placeholder="Staff, customer, action or reason" />
      </div>
      <Gate q={res}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty icon="list" title="No staff actions yet" />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Staff</th>
                    <th>Action</th>
                    <th>Customer / item</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((a) => (
                    <tr key={a.id} onClick={() => a.target_user && (location.hash = `#/customers/${a.target_user}`)}>
                      <td data-label="When">{dt(a.at)}</td>
                      <td data-label="Staff">
                        <b className="cell-title">{a.staff_email}</b>
                        <small className="muted block">{a.staff_role}</small>
                      </td>
                      <td data-label="Action">
                        <Badge tone={a.action.includes('frozen') || a.action.includes('cancel') || a.action.includes('removed') ? 'red' : a.action.includes('viewed') ? 'grey' : 'green'}>{actionLabel(a.action)}</Badge>
                      </td>
                      <td data-label="Item">{a.target_name ?? a.target ?? '—'}</td>
                      <td data-label="Reason" className="wrap">
                        {a.reason ?? '—'}
                        {a.detail && Object.keys(a.detail).length > 0 && <small className="muted block mono">{JSON.stringify(a.detail)}</small>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Gate>
    </>
  );
}

export function StaffPage({ me }: { me: Me }) {
  const res = useRpc<any>('admin_staff');
  const [twofa, setTwofa] = useState<Record<string, boolean> | null>(null);
  const [invite, setInvite] = useState(false);
  const [edit, setEdit] = useState<any>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('support');
  const owner = can(me, 'staff');
  useEffect(() => {
    rpc<Record<string, boolean>>('admin_staff_2fa').then(setTwofa, () => setTwofa(null));
  }, [res.data]);
  return (
    <>
      <PageHead
        title="Staff & roles"
        sub="Who can use Knock Admin and what each role can do. Everyone must use 2-step sign-in."
        actions={
          owner && (
            <button className="btn sm primary" onClick={() => setInvite(true)}>
              <Icon name="plus" size={16} /> Invite
            </button>
          )
        }
      />
      <Gate q={res}>
        {(d) => (
          <div className="stack lg">
            <Card pad={false}>
              <div className="list">
                {d.staff.map((s: any) => (
                  <div key={s.user_id} className="list-row">
                    <Avatar name={s.name || s.email} size={38} />
                    <span className="grow">
                      <b>
                        {s.name || s.email} {s.user_id === me.staff?.id && <span className="muted">(you)</span>}
                      </b>
                      <small>
                        {s.email} · last active {ago(s.last_seen)}
                      </small>
                    </span>
                    <span className="right">
                      <span className="badges">
                        <Badge tone={s.role === 'owner' ? 'dark' : 'grey'}>{s.role}</Badge>
                        {!s.active && <Badge tone="red">Removed</Badge>}
                        {twofa && (twofa[s.user_id] ? <Badge tone="green">2-step on</Badge> : <Badge tone="orange">No 2-step</Badge>)}
                      </span>
                      {owner && (
                        <button className="link small" onClick={() => setEdit({ ...s, newRole: s.role, newActive: s.active })}>
                          Change
                        </button>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
            {d.invites.length > 0 && (
              <Card title="Invites waiting" pad={false}>
                <div className="list">
                  {d.invites.map((i: any) => (
                    <div key={i.email} className="list-row">
                      <span className="tx-icon">
                        <Icon name="send" size={18} />
                      </span>
                      <span className="grow">
                        <b>{i.email}</b>
                        <small>
                          {i.role} · expires {ago(i.expires_at)}
                        </small>
                      </span>
                      {owner && (
                        <button className="link danger small" onClick={() => rpc('admin_revoke_invite', { email: i.email }).then(res.reload)}>
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
            )}
            <Card title="What each role can do">
              <div className="roles">
                {Object.entries(ROLES).map(([k, v]) => (
                  <div key={k}>
                    <Badge tone={k === 'owner' ? 'dark' : 'grey'}>{k}</Badge>
                    <span>{v.split(' · ')[1]}</span>
                  </div>
                ))}
              </div>
              <p className="muted small">
                How invites work: the person signs up for a Knock account with the invited email (or uses the one they have), then signs in here. They join with the role you chose and must turn on 2-step sign-in before seeing anything.
              </p>
            </Card>
          </div>
        )}
      </Gate>
      {invite && (
        <ActionSheet title="Invite staff" confirm="Send invite" needReason={false} body="Valid for 7 days." onRun={() => rpc('admin_invite_staff', { email, role })} onClose={() => setInvite(false)} onDone={res.reload}>
          <Field label="Email">
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@knock.ng" autoFocus />
          </Field>
          <Field label="Role">
            <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
              {Object.entries(ROLES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
        </ActionSheet>
      )}
      {edit && (
        <ActionSheet title={`Change ${edit.name || edit.email}`} confirm="Save" needReason={false} onRun={() => rpc('admin_set_staff', { staff_id: edit.user_id, role: edit.newRole, active: edit.newActive })} onClose={() => setEdit(null)} onDone={res.reload}>
          <Field label="Role">
            <select className="input" value={edit.newRole} onChange={(e) => setEdit({ ...edit, newRole: e.target.value })}>
              {Object.entries(ROLES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Segmented value={edit.newActive ? 'on' : 'off'} onChange={(v) => setEdit({ ...edit, newActive: v === 'on' })} options={[['on', 'Has access'], ['off', 'Remove access']]} />
        </ActionSheet>
      )}
    </>
  );
}


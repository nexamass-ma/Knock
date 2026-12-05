-- Knock Admin (staff operations dashboard), 2026-12-05.
-- Applied to Supabase project "knock" (djpvptztfafyawuaqnrf).
--
-- Design:
--  * Staff, invites, the audit log, notes, staff locks and balance adjustments live in
--    schema knock_private, which the Data API does not expose. Nothing here is readable
--    by the customer app.
--  * The admin app talks to the database only through the public.admin_* functions below.
--    Every one of them calls knock_private.staff_guard(permission), which refuses anyone who
--    is not active staff, who has not passed two-step sign-in (aal2) in this session, or whose
--    role lacks the permission.
--  * Every staff action (and every customer profile opened) is written to knock_private.audit_log.
--  * Balance adjustments need two people: one requests, a different admin/owner approves.
--  * Roles: owner, admin, compliance, finance, support, viewer.

create schema if not exists knock_private;

create table if not exists knock_private.staff (
  user_id uuid primary key references auth.users on delete cascade,
  email text not null,
  name text not null default '',
  role text not null check (role in ('owner', 'admin', 'compliance', 'finance', 'support', 'viewer')),
  active boolean not null default true,
  added_by uuid,
  created_at timestamptz not null default now(),
  last_seen timestamptz
);

create table if not exists knock_private.staff_invites (
  email text primary key,
  role text not null check (role in ('owner', 'admin', 'compliance', 'finance', 'support', 'viewer')),
  invited_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_at timestamptz
);

create table if not exists knock_private.audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  staff_id uuid,
  staff_email text,
  staff_role text,
  action text not null,
  target_user uuid,
  target text,
  reason text,
  detail jsonb not null default '{}'::jsonb,
  ip text
);
create index if not exists audit_log_at on knock_private.audit_log (at desc);
create index if not exists audit_log_target on knock_private.audit_log (target_user, at desc);

create table if not exists knock_private.notes (
  id bigserial primary key,
  user_id uuid not null references auth.users on delete cascade,
  staff_id uuid,
  staff_email text,
  body text not null,
  created_at timestamptz not null default now()
);

-- A staff freeze. While a row exists the customer cannot unfreeze themselves.
create table if not exists knock_private.staff_locks (
  user_id uuid primary key references auth.users on delete cascade,
  reason text not null,
  locked_by uuid,
  locked_at timestamptz not null default now(),
  released_at timestamptz
);

create table if not exists knock_private.adjustments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  currency text not null check (currency in ('NGN', 'USD')),
  amount numeric not null check (amount <> 0),
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'applied', 'rejected')),
  requested_by uuid not null,
  requested_email text,
  requested_at timestamptz not null default now(),
  decided_by uuid,
  decided_email text,
  decided_at timestamptz,
  decision_note text,
  tx_id text
);

-- Settings the customer app can read (rates spread, fees, limits). Staff change them here.
-- (columns added after the first deploy)
alter table knock_private.staff_invites add column if not exists used_at timestamptz;
alter table knock_private.staff_locks add column if not exists released_at timestamptz;

create table if not exists public.app_config (
  key text primary key,
  value jsonb not null,
  note text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.app_config enable row level security;
create policy "anyone reads config" on public.app_config for select to anon, authenticated using (true);

insert into public.app_config (key, value, note) values
  ('spread_pct', '1', 'Knock margin on each side of the market USDT/USDC to NGN rate, in percent'),
  ('fee_withdrawal_ngn', '0', 'Flat fee on Naira withdrawals to a bank, in Naira'),
  ('fee_usd_send', '1', 'Flat fee on sending USDT/USDC out, in dollars'),
  ('tier1_daily_ngn', '50000', 'Tier 1 daily send limit, in Naira'),
  ('tier2_daily_ngn', '1000000', 'Tier 2 daily send limit, in Naira'),
  ('tier3_daily_ngn', '10000000', 'Tier 3 daily send limit, in Naira'),
  ('hold_large_amount_ngn', '2000000', 'Withdrawals at or above this (Naira value) are held for review'),
  ('maintenance', 'false', 'When true, show a maintenance banner in the app')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Permissions

create or replace function knock_private.role_can(role text, perm text) returns boolean
language sql immutable set search_path = '' as $$
  select case perm
    when 'view' then true
    when 'note' then role <> 'viewer'
    when 'freeze' then role in ('owner', 'admin', 'compliance', 'support')
    when 'devices' then role in ('owner', 'admin', 'compliance', 'support')
    when 'holds' then role in ('owner', 'admin', 'compliance')
    when 'kyc' then role in ('owner', 'admin', 'compliance')
    when 'adjust_request' then role in ('owner', 'admin', 'finance')
    when 'adjust_approve' then role in ('owner', 'admin')
    when 'config' then role in ('owner', 'admin', 'finance')
    when 'audit' then role in ('owner', 'admin', 'compliance')
    when 'staff' then role = 'owner'
    else false end
$$;

-- Returns the calling staff member, or raises. Every admin_* function starts here.
create or replace function knock_private.staff_guard(perm text) returns knock_private.staff
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff;
begin
  if auth.uid() is null then raise exception 'KNOCK:signed_out|Sign in again.'; end if;
  select * into s from knock_private.staff where user_id = auth.uid() and active;
  if s.user_id is null then raise exception 'KNOCK:not_staff|This account is not Knock staff.'; end if;
  if coalesce(auth.jwt()->>'aal', 'aal1') <> 'aal2' then
    raise exception 'KNOCK:mfa|Enter your authenticator code to continue.';
  end if;
  if not knock_private.role_can(s.role, perm) then
    raise exception 'KNOCK:forbidden|Your role (%) cannot do this.', s.role;
  end if;
  update knock_private.staff set last_seen = now() where user_id = s.user_id and (last_seen is null or last_seen < now() - interval '1 minute');
  return s;
end;
$$;

create or replace function knock_private.audit(s knock_private.staff, action text, target_user uuid, target text, reason text, detail jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into knock_private.audit_log (staff_id, staff_email, staff_role, action, target_user, target, reason, detail, ip)
  values (s.user_id, s.email, s.role, action, target_user, target, nullif(trim(coalesce(reason, '')), ''), coalesce(detail, '{}'::jsonb), public.knock_ip())
$$;

create or replace function knock_private.need_reason(reason text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if length(trim(coalesce(reason, ''))) < 4 then raise exception 'KNOCK:reason|Write a short reason. It goes in the audit log.'; end if;
  return left(trim(reason), 500);
end;
$$;

-- Touches the wallet so the customer app picks up profile changes (tier, freeze) at once.
create or replace function knock_private.touch_wallet(u uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform knock_private.knock_trusted();
  update public.wallets set writer = 'server', state = state where user_id = u;
end;
$$;

-- ---------------------------------------------------------------------------
-- Customers cannot lift a staff freeze themselves.

create or replace function public.unfreeze_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'You are signed out. Log in again.'; end if;
  if exists (select 1 from knock_private.staff_locks l where l.user_id = me and l.released_at is null) then
    raise exception 'Knock froze this account for a security review. Contact support to unfreeze it.';
  end if;
  if not public.recent_password(600) then raise exception 'Confirm your password to unfreeze.'; end if;
  if not knock_private.mfa_ok(me) then raise exception 'Enter your authenticator code to continue.'; end if;
  update public.profiles set frozen_at = null, frozen_reason = null where id = me;
  perform knock_private.push_notice(me, 'Your account is unfrozen', 'You can send and withdraw again.');
end;
$$;

-- ---------------------------------------------------------------------------
-- Session: who am I, and claim a pending invite. No aal2 needed (the app uses it to
-- decide whether to show the two-step setup).

create or replace function public.admin_me() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  em text := lower(nullif(auth.jwt()->>'email', ''));
  s knock_private.staff;
  inv knock_private.staff_invites;
begin
  if me is null then return jsonb_build_object('staff', null); end if;
  select * into s from knock_private.staff where user_id = me;
  if s.user_id is null and em is not null then
    select * into inv from knock_private.staff_invites where email = em and expires_at > now() and used_at is null;
    if inv.email is not null then
      insert into knock_private.staff (user_id, email, name, role, added_by)
      values (me, em, coalesce((select name from public.profiles where id = me), ''), inv.role, inv.invited_by)
      returning * into s;
      update knock_private.staff_invites set used_at = now() where email = em;
      perform knock_private.audit(s, 'staff.joined', me, em, null, jsonb_build_object('role', inv.role));
    end if;
  end if;
  if s.user_id is null or not s.active then
    return jsonb_build_object('staff', null, 'email', em);
  end if;
  return jsonb_build_object('staff', jsonb_build_object('id', s.user_id, 'email', s.email, 'name', s.name, 'role', s.role),
    'aal', coalesce(auth.jwt()->>'aal', 'aal1'),
    'perms', (select jsonb_agg(p) from unnest(array['view','note','freeze','devices','holds','kyc','adjust_request','adjust_approve','config','audit','staff']) p
              where knock_private.role_can(s.role, p)));
end;
$$;

-- ---------------------------------------------------------------------------
-- Overview

create or replace function public.admin_overview() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('view');
  r jsonb;
begin
  select jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'users_24h', (select count(*) from public.profiles where created_at > now() - interval '24 hours'),
    'users_7d', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'tiers', (select coalesce(jsonb_object_agg(tier, n), '{}'::jsonb) from (select tier, count(*) n from public.profiles group by tier) t),
    'ngn_total', (select coalesce(sum(balance_ngn), 0) from public.wallets),
    'usd_total', (select coalesce(sum(balance_usd), 0) from public.wallets),
    'tx_24h', (select count(*) from public.transactions where created_at > now() - interval '24 hours'),
    'ngn_volume_24h', (select coalesce(sum(abs(amount_ngn)), 0) from public.transactions where created_at > now() - interval '24 hours' and status = 'completed'),
    'usd_volume_24h', (select coalesce(sum(abs(amount_usd)), 0) from public.transactions where created_at > now() - interval '24 hours' and status = 'completed'),
    'failed_24h', (select count(*) from public.transactions where created_at > now() - interval '24 hours' and status = 'failed'),
    'pending_tx', (select count(*) from public.transactions where status = 'pending'),
    'open_holds', (select count(*) from public.risk_flags where status = 'open'),
    'frozen', (select count(*) from public.profiles where frozen_at is not null),
    'staff_locked', (select count(*) from knock_private.staff_locks where released_at is null),
    'pending_adjustments', (select count(*) from knock_private.adjustments where status = 'pending'),
    'cooling_addresses', (select count(*) from public.withdrawal_addresses where removed_at is null and active_at > now()),
    'logins_24h', (select count(*) from public.login_events where created_at > now() - interval '24 hours'),
    'new_devices_24h', (select count(*) from public.login_events where created_at > now() - interval '24 hours' and new_device),
    'rewards_total', (select coalesce(sum(amount), 0) from public.rewards),
    'daily', (select jsonb_agg(jsonb_build_object('day', d::date, 'count', coalesce(x.n, 0), 'ngn', coalesce(x.ngn, 0), 'usd', coalesce(x.usd, 0), 'signups', coalesce(y.n, 0)) order by d)
      from generate_series((now() at time zone 'Africa/Lagos')::date - 13, (now() at time zone 'Africa/Lagos')::date, interval '1 day') d
      left join (select (created_at at time zone 'Africa/Lagos')::date dd, count(*) n, sum(abs(amount_ngn)) ngn, sum(abs(coalesce(amount_usd, 0))) usd
                 from public.transactions where status = 'completed' and created_at > now() - interval '15 days' group by 1) x on x.dd = d::date
      left join (select (created_at at time zone 'Africa/Lagos')::date dd, count(*) n from public.profiles where created_at > now() - interval '15 days' group by 1) y on y.dd = d::date),
    'kinds_7d', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'count', n, 'ngn', ngn, 'usd', usd) order by n desc), '[]'::jsonb) from
      (select kind, count(*) n, sum(abs(amount_ngn)) ngn, sum(abs(coalesce(amount_usd, 0))) usd from public.transactions
       where created_at > now() - interval '7 days' group by kind) k),
    'recent', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from
      (select t.user_id, t.id, t.ref, t.kind, t.title, t.amount_ngn, t.amount_usd, t.status, t.created_at, p.name
       from public.transactions t left join public.profiles p on p.id = t.user_id order by t.created_at desc limit 8) t)
  ) into r;
  return r;
end;
$$;

-- ---------------------------------------------------------------------------
-- Customers

create or replace function public.admin_users(q text default '', tier int default null, status text default '', lim int default 50, off int default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('view');
  qq text := lower(trim(coalesce(q, '')));
  r jsonb;
begin
  lim := least(greatest(coalesce(lim, 50), 1), 200);
  with base as (
    select p.id, p.name, p.phone, p.account_number, p.tier, p.created_at, p.frozen_at, p.referral_code,
      (select max(e.created_at) from public.login_events e where e.user_id = p.id) last_login, w.balance_ngn, w.balance_usd,
      exists (select 1 from knock_private.staff_locks l where l.user_id = p.id and l.released_at is null) staff_locked,
      (select count(*) from public.risk_flags f where f.user_id = p.id and f.status = 'open') open_holds,
      exists (select 1 from knock_private.staff st where st.user_id = p.id and st.active) is_staff
    from public.profiles p
    left join public.wallets w on w.user_id = p.id
    where (qq = '' or lower(p.name) like '%' || qq || '%'
           or p.phone like '%' || regexp_replace(qq, '\D', '', 'g') || '%' and regexp_replace(qq, '\D', '', 'g') <> ''
           or p.account_number = qq or lower(p.referral_code) = qq or p.id::text = qq)
      and (admin_users.tier is null or p.tier = admin_users.tier)
      and (coalesce(admin_users.status, '') = '' or (admin_users.status = 'frozen' and p.frozen_at is not null)
           or (admin_users.status = 'held' and exists (select 1 from public.risk_flags f where f.user_id = p.id and f.status = 'open'))
           or (admin_users.status = 'active' and p.frozen_at is null))
  )
  select jsonb_build_object('total', (select count(*) from base),
    'rows', coalesce((select jsonb_agg(row_to_json(b)) from (select * from base order by created_at desc limit lim offset greatest(off, 0)) b), '[]'::jsonb))
  into r;
  return r;
end;
$$;

create or replace function public.admin_user(u uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('view');
  r jsonb;
begin
  if not exists (select 1 from public.profiles where id = u) then raise exception 'KNOCK:not_found|No customer with that id.'; end if;
  perform knock_private.audit(s, 'customer.viewed', u, null, null);
  select jsonb_build_object(
    'profile', (select row_to_json(x) from (select p.*,
        (select max(e.created_at) from public.login_events e where e.user_id = p.id) last_login,
        (select name from public.profiles rp where rp.id = p.referred_by) referred_by_name
      from public.profiles p where p.id = u) x),
    'wallet', (select jsonb_build_object('ngn', w.balance_ngn, 'usd', w.balance_usd, 'updated_at', w.updated_at, 'writer', w.writer, 'opened', coalesce(w.state->>'createdAt', '') <> '')
      from public.wallets w where w.user_id = u),
    'lock', (select row_to_json(l) from knock_private.staff_locks l where l.user_id = u and l.released_at is null),
    'transactions', (select coalesce(jsonb_agg(row_to_json(t) order by t.created_at desc), '[]'::jsonb) from
      (select id, ref, kind, title, amount_ngn, amount_usd, status, details, created_at from public.transactions where user_id = u order by created_at desc limit 100) t),
    'holds', (select coalesce(jsonb_agg(row_to_json(f) order by f.created_at desc), '[]'::jsonb) from public.risk_flags f where f.user_id = u),
    'devices', (select coalesce(jsonb_agg(row_to_json(d) order by d.last_seen desc), '[]'::jsonb) from
      (select device_id, label, user_agent, ip, first_seen, last_seen, revoked_at from public.devices where user_id = u) d),
    'logins', (select coalesce(jsonb_agg(row_to_json(e) order by e.created_at desc), '[]'::jsonb) from
      (select * from public.login_events where user_id = u order by created_at desc limit 30) e),
    'addresses', (select coalesce(jsonb_agg(row_to_json(a) order by a.created_at desc), '[]'::jsonb) from public.withdrawal_addresses a where a.user_id = u),
    'rewards', (select coalesce(jsonb_agg(row_to_json(rw) order by rw.created_at desc), '[]'::jsonb) from public.rewards rw where rw.user_id = u),
    'referrals', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'created_at', p.created_at) order by p.created_at desc), '[]'::jsonb)
      from public.profiles p where p.referred_by = u),
    'notes', (select coalesce(jsonb_agg(row_to_json(n) order by n.created_at desc), '[]'::jsonb) from knock_private.notes n where n.user_id = u),
    'adjustments', (select coalesce(jsonb_agg(row_to_json(a) order by a.requested_at desc), '[]'::jsonb) from knock_private.adjustments a where a.user_id = u),
    'audit', (select coalesce(jsonb_agg(row_to_json(a) order by a.at desc), '[]'::jsonb) from
      (select id, at, staff_email, action, reason, detail from knock_private.audit_log where target_user = u and action <> 'customer.viewed' order by at desc limit 50) a)
  ) into r;
  return r;
end;
$$;

create or replace function public.admin_freeze(u uuid, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('freeze');
  why text := knock_private.need_reason(reason);
begin
  update public.profiles set frozen_at = coalesce(frozen_at, now()), frozen_reason = 'Frozen by Knock: ' || left(why, 150) where id = u;
  if not found then raise exception 'KNOCK:not_found|No customer with that id.'; end if;
  insert into knock_private.staff_locks (user_id, reason, locked_by) values (u, why, s.user_id)
    on conflict (user_id) do update set reason = excluded.reason, locked_by = excluded.locked_by, locked_at = now(), released_at = null;
  update public.devices set revoked_at = now() where user_id = u and revoked_at is null;
  perform knock_private.touch_wallet(u);
  perform knock_private.push_notice(u, 'Your account is frozen for a review', 'Knock froze your account while we check some activity. Money can still come in. Contact support if you have questions.');
  perform knock_private.audit(s, 'customer.frozen', u, null, why);
end;
$$;

create or replace function public.admin_unfreeze(u uuid, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('freeze');
  why text := knock_private.need_reason(reason);
begin
  update public.profiles set frozen_at = null, frozen_reason = null where id = u;
  if not found then raise exception 'KNOCK:not_found|No customer with that id.'; end if;
  update knock_private.staff_locks set released_at = now() where user_id = u and released_at is null;
  perform knock_private.touch_wallet(u);
  perform knock_private.push_notice(u, 'Your account is unfrozen', 'Our review is done. You can send and withdraw again.');
  perform knock_private.audit(s, 'customer.unfrozen', u, null, why);
end;
$$;

-- Signs the customer out everywhere: their app leaves within a minute (device_ping).
create or replace function public.admin_signout_devices(u uuid, reason text) returns int
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('devices');
  why text := knock_private.need_reason(reason);
  n int;
begin
  update public.devices set revoked_at = now() where user_id = u and revoked_at is null;
  get diagnostics n = row_count;
  perform knock_private.audit(s, 'customer.signed_out', u, null, why, jsonb_build_object('devices', n));
  return n;
end;
$$;

create or replace function public.admin_set_tier(u uuid, new_tier int, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('kyc');
  why text := knock_private.need_reason(reason);
  old int;
begin
  if new_tier not between 1 and 3 then raise exception 'KNOCK:bad|Tier must be 1, 2 or 3.'; end if;
  select tier into old from public.profiles where id = u;
  if old is null then raise exception 'KNOCK:not_found|No customer with that id.'; end if;
  update public.profiles set tier = new_tier where id = u;
  perform knock_private.touch_wallet(u);
  perform knock_private.push_notice(u, 'Your account level changed', 'You are now on Tier ' || new_tier || '.');
  perform knock_private.audit(s, 'customer.tier_changed', u, null, why, jsonb_build_object('from', old, 'to', new_tier));
end;
$$;

create or replace function public.admin_add_note(u uuid, body text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('note');
begin
  if length(trim(coalesce(body, ''))) < 2 then raise exception 'KNOCK:bad|Write a note first.'; end if;
  insert into knock_private.notes (user_id, staff_id, staff_email, body) values (u, s.user_id, s.email, left(trim(body), 2000));
  perform knock_private.audit(s, 'customer.note_added', u, null, null);
end;
$$;

create or replace function public.admin_remove_address(address_id uuid, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('freeze');
  why text := knock_private.need_reason(reason);
  a public.withdrawal_addresses;
begin
  update public.withdrawal_addresses set removed_at = now() where id = address_id and removed_at is null returning * into a;
  if a.id is null then raise exception 'KNOCK:not_found|That address is already removed.'; end if;
  perform knock_private.push_notice(a.user_id, 'A saved address was removed', 'Knock removed ' || coalesce(nullif(a.label, ''), coalesce(a.address, a.account)) || ' from your saved addresses during a security review.');
  perform knock_private.audit(s, 'address.removed', a.user_id, coalesce(a.address, a.account), why);
end;
$$;

-- ---------------------------------------------------------------------------
-- Transactions

create or replace function public.admin_transactions(q text default '', kind text default '', status text default '', days int default 30, lim int default 100, off int default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('view');
  qq text := lower(trim(coalesce(q, '')));
  r jsonb;
begin
  lim := least(greatest(coalesce(lim, 100), 1), 500);
  with base as (
    select t.user_id, t.id, t.ref, t.kind, t.title, t.amount_ngn, t.amount_usd, t.status, t.details, t.created_at, p.name, p.account_number
    from public.transactions t left join public.profiles p on p.id = t.user_id
    where t.created_at > now() - make_interval(days => least(greatest(coalesce(days, 30), 1), 3650))
      and (coalesce(admin_transactions.kind, '') = '' or t.kind = admin_transactions.kind)
      and (coalesce(admin_transactions.status, '') = '' or t.status = admin_transactions.status)
      and (qq = '' or lower(coalesce(t.ref, '')) like '%' || qq || '%' or lower(t.id) = qq or lower(t.title) like '%' || qq || '%'
           or lower(coalesce(p.name, '')) like '%' || qq || '%' or p.account_number = qq or t.details::text ilike '%' || qq || '%')
  )
  select jsonb_build_object('total', (select count(*) from base),
    'ngn', (select coalesce(sum(amount_ngn), 0) from base where status = 'completed'),
    'usd', (select coalesce(sum(amount_usd), 0) from base where status = 'completed'),
    'kinds', (select coalesce(jsonb_agg(distinct t.kind), '[]'::jsonb) from public.transactions t),
    'rows', coalesce((select jsonb_agg(row_to_json(b)) from (select * from base order by created_at desc limit lim offset greatest(off, 0)) b), '[]'::jsonb))
  into r;
  return r;
end;
$$;

-- ---------------------------------------------------------------------------
-- Holds (risk flags)

create or replace function public.admin_holds(status text default 'open') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('view');
begin
  return coalesce((select jsonb_agg(row_to_json(x) order by x.created_at desc) from (
    select f.*, p.name, p.account_number, p.tier, p.frozen_at, t.title, t.details, t.ref
    from public.risk_flags f
    left join public.profiles p on p.id = f.user_id
    left join public.transactions t on t.user_id = f.user_id and t.id = f.tx_id
    where coalesce(admin_holds.status, '') = '' or f.status = admin_holds.status
    order by f.created_at desc limit 300) x), '[]'::jsonb);
end;
$$;

create or replace function public.admin_release_hold(flag_id uuid, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('holds');
  why text := knock_private.need_reason(reason);
  f public.risk_flags;
begin
  select * into f from public.risk_flags where id = flag_id;
  if f.id is null or f.status <> 'open' then raise exception 'KNOCK:gone|This hold is no longer open.'; end if;
  if exists (select 1 from knock_private.staff_locks l where l.user_id = f.user_id and l.released_at is null) then
    raise exception 'KNOCK:locked|This customer is frozen by Knock. Unfreeze them first.';
  end if;
  perform knock_private.staff_release_hold(f.user_id, f.tx_id);
  perform knock_private.audit(s, 'hold.released', f.user_id, f.tx_id, why, jsonb_build_object('rules', f.rules, 'ngn', f.amount_ngn, 'usd', f.amount_usd));
end;
$$;

-- Cancels a held payment and returns the money to the customer.
create or replace function public.admin_cancel_hold(flag_id uuid, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('holds');
  why text := knock_private.need_reason(reason);
  f public.risk_flags;
  st jsonb;
  t jsonb;
  out_txs jsonb := '[]'::jsonb;
  found_ boolean := false;
begin
  select * into f from public.risk_flags where id = flag_id;
  if f.id is null or f.status <> 'open' then raise exception 'KNOCK:gone|This hold is no longer open.'; end if;
  perform knock_private.knock_trusted();
  select state into st from public.wallets where user_id = f.user_id for update;
  for t in select * from jsonb_array_elements(coalesce(st->'txs', '[]'::jsonb)) loop
    if t->>'id' = f.tx_id and coalesce((t->>'hold')::boolean, false) and t->>'status' = 'pending' then
      found_ := true;
      st := jsonb_set(st, '{balance}', to_jsonb(round(coalesce((st->>'balance')::numeric, 0) - least(coalesce((t->>'amount')::numeric, 0), 0), 2)));
      st := jsonb_set(st, '{usd}', to_jsonb(round(coalesce((st->>'usd')::numeric, 0) - least(coalesce((t->>'usd')::numeric, 0), 0), 2)));
      t := t || jsonb_build_object('status', 'failed', 'cancelled', true, 'hold', false, 'cancelledBy', 'knock');
    end if;
    out_txs := out_txs || jsonb_build_array(t);
  end loop;
  if found_ then
    update public.wallets set state = jsonb_set(st, '{txs}', out_txs), writer = 'server' where user_id = f.user_id;
  end if;
  update public.risk_flags set status = 'cancelled', resolved_at = now() where id = flag_id;
  perform knock_private.push_notice(f.user_id, 'Payment cancelled', 'After a security check we cancelled your payment and returned the money to your balance.');
  perform knock_private.audit(s, 'hold.cancelled', f.user_id, f.tx_id, why, jsonb_build_object('rules', f.rules, 'refunded', found_));
end;
$$;

-- ---------------------------------------------------------------------------
-- Withdrawals and new addresses

create or replace function public.admin_withdrawals(status text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('view');
begin
  return jsonb_build_object(
    'rows', coalesce((select jsonb_agg(row_to_json(x)) from (
      select t.user_id, t.id, t.ref, t.kind, t.title, t.amount_ngn, t.amount_usd, t.status, t.details, t.created_at, p.name, p.account_number
      from public.transactions t left join public.profiles p on p.id = t.user_id
      where t.kind in ('withdrawal', 'usd_cashout', 'usd_send') and (coalesce(admin_withdrawals.status, '') = '' or t.status = admin_withdrawals.status)
      order by t.created_at desc limit 300) x), '[]'::jsonb),
    'addresses', coalesce((select jsonb_agg(row_to_json(a)) from (
      select a.*, p.name from public.withdrawal_addresses a left join public.profiles p on p.id = a.user_id
      where a.removed_at is null order by a.created_at desc limit 200) a), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- Balance adjustments (two people)

create or replace function public.admin_request_adjustment(u uuid, currency text, amount numeric, reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('adjust_request');
  why text := knock_private.need_reason(reason);
  id_ uuid;
  cap numeric;
begin
  if currency not in ('NGN', 'USD') then raise exception 'KNOCK:bad|Choose NGN or USD.'; end if;
  amount := round(amount, 2);
  if amount is null or amount = 0 then raise exception 'KNOCK:bad|Enter an amount (negative to take money out).'; end if;
  cap := case when currency = 'NGN' then 50000000 else 50000 end;
  if abs(amount) > cap then raise exception 'KNOCK:bad|That amount is too large for an adjustment.'; end if;
  if not exists (select 1 from public.profiles where id = u) then raise exception 'KNOCK:not_found|No customer with that id.'; end if;
  insert into knock_private.adjustments (user_id, currency, amount, reason, requested_by, requested_email)
  values (u, currency, amount, why, s.user_id, s.email) returning id into id_;
  perform knock_private.audit(s, 'adjustment.requested', u, id_::text, why, jsonb_build_object('currency', currency, 'amount', amount));
  return id_;
end;
$$;

create or replace function public.admin_decide_adjustment(adj_id uuid, approve boolean, note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('adjust_approve');
  a knock_private.adjustments;
  st jsonb;
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  tx jsonb;
  bal numeric;
  field text;
begin
  select * into a from knock_private.adjustments where id = adj_id for update;
  if a.id is null or a.status <> 'pending' then raise exception 'KNOCK:gone|This adjustment was already decided.'; end if;
  if a.requested_by = s.user_id then raise exception 'KNOCK:four_eyes|Someone else must approve an adjustment you requested.'; end if;
  if not approve then
    update knock_private.adjustments set status = 'rejected', decided_by = s.user_id, decided_email = s.email, decided_at = now(), decision_note = left(note, 500) where id = adj_id;
    perform knock_private.audit(s, 'adjustment.rejected', a.user_id, adj_id::text, note);
    return;
  end if;
  field := case when a.currency = 'NGN' then 'balance' else 'usd' end;
  perform knock_private.knock_trusted();
  select state into st from public.wallets where user_id = a.user_id for update;
  if coalesce(st->>'createdAt', '') = '' then
    st := jsonb_build_object('createdAt', now_ms, 'balance', 0, 'usd', 0, 'txs', '[]'::jsonb, 'notices', '[]'::jsonb, 'pin', null);
  end if;
  bal := coalesce((st->>field)::numeric, 0);
  if bal + a.amount < 0 then raise exception 'KNOCK:balance|The customer only has % %. This would make the balance negative.', a.currency, bal; end if;
  tx := jsonb_build_object('id', 'tx_' || substr(md5(random()::text), 1, 8), 'ref', 'KNA' || upper(substr(md5(random()::text), 1, 9)),
    'kind', 'adjustment', 'title', case when a.amount > 0 then 'Credit from Knock' else 'Correction by Knock' end,
    'status', 'completed', 'at', now_ms,
    'details', jsonb_build_array(jsonb_build_array('Reason', a.reason)))
    || case when a.currency = 'NGN' then jsonb_build_object('amount', a.amount) else jsonb_build_object('amount', 0, 'usd', a.amount) end;
  st := jsonb_set(st, array[field], to_jsonb(round(bal + a.amount, 2)));
  st := jsonb_set(st, '{txs}', jsonb_build_array(tx) || coalesce(st->'txs', '[]'::jsonb));
  update public.wallets set state = st, writer = 'server' where user_id = a.user_id;
  update knock_private.adjustments set status = 'applied', decided_by = s.user_id, decided_email = s.email, decided_at = now(),
    decision_note = left(note, 500), tx_id = tx->>'id' where id = adj_id;
  perform knock_private.push_notice(a.user_id, case when a.amount > 0 then 'Knock credited your account' else 'Knock corrected your balance' end,
    a.reason);
  perform knock_private.audit(s, 'adjustment.applied', a.user_id, adj_id::text, note, jsonb_build_object('currency', a.currency, 'amount', a.amount, 'tx', tx->>'id', 'requested_by', a.requested_email));
end;
$$;

create or replace function public.admin_adjustments(status text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('view');
begin
  return coalesce((select jsonb_agg(row_to_json(x) order by x.requested_at desc) from (
    select a.*, p.name, p.account_number from knock_private.adjustments a left join public.profiles p on p.id = a.user_id
    where coalesce(admin_adjustments.status, '') = '' or a.status = admin_adjustments.status
    order by a.requested_at desc limit 300) x), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Rewards and referrals

create or replace function public.admin_rewards() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('view');
begin
  return jsonb_build_object(
    'total', (select coalesce(sum(amount), 0) from public.rewards),
    'by_kind', (select coalesce(jsonb_object_agg(kind, jsonb_build_object('count', n, 'amount', amt)), '{}'::jsonb) from (select kind, count(*) n, sum(amount) amt from public.rewards group by kind) k),
    'referred_users', (select count(*) from public.profiles where referred_by is not null),
    'top', (select coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) from (
      select p.id, p.name, p.referral_code, count(r.id) referred,
        (select coalesce(sum(amount), 0) from public.rewards w where w.user_id = p.id and w.kind = 'referral') earned
      from public.profiles p join public.profiles r on r.referred_by = p.id group by p.id order by count(r.id) desc limit 20) x),
    'rows', (select coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) from (
      select w.*, p.name, sp.name source_name from public.rewards w left join public.profiles p on p.id = w.user_id
      left join public.profiles sp on sp.id = w.source_user order by w.created_at desc limit 200) x));
end;
$$;

-- ---------------------------------------------------------------------------
-- Security activity (logins and devices across all customers)

create or replace function public.admin_security_activity() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('view');
begin
  return jsonb_build_object(
    'logins', (select coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) from (
      select e.*, p.name from public.login_events e left join public.profiles p on p.id = e.user_id order by e.created_at desc limit 200) x),
    'frozen', (select coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) from (
      select p.id, p.name, p.account_number, p.frozen_at, p.frozen_reason, l.reason lock_reason, l.locked_at, st.email locked_by
      from public.profiles p left join knock_private.staff_locks l on l.user_id = p.id and l.released_at is null left join knock_private.staff st on st.user_id = l.locked_by
      where p.frozen_at is not null order by p.frozen_at desc) x),
    'shared_ips', (select coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) from (
      select ip, count(distinct user_id) users, max(created_at) last_at from public.login_events
      where ip is not null and created_at > now() - interval '30 days' group by ip having count(distinct user_id) > 1 order by 2 desc limit 50) x));
end;
$$;

-- ---------------------------------------------------------------------------
-- Settings

create or replace function public.admin_config_set(k text, v jsonb, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('config');
  why text := knock_private.need_reason(reason);
  old jsonb;
begin
  select value into old from public.app_config where key = k;
  if old is null then raise exception 'KNOCK:not_found|Unknown setting.'; end if;
  if jsonb_typeof(old) <> jsonb_typeof(v) then raise exception 'KNOCK:bad|That setting needs a % value.', jsonb_typeof(old); end if;
  if jsonb_typeof(v) = 'number' and (v::text)::numeric < 0 then raise exception 'KNOCK:bad|Use zero or more.'; end if;
  update public.app_config set value = v, updated_at = now(), updated_by = s.email where key = k;
  perform knock_private.audit(s, 'config.changed', null, k, why, jsonb_build_object('from', old, 'to', v));
end;
$$;

-- ---------------------------------------------------------------------------
-- Audit log

create or replace function public.admin_audit(q text default '', lim int default 200) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('audit');
  qq text := lower(trim(coalesce(q, '')));
begin
  return coalesce((select jsonb_agg(row_to_json(x)) from (
    select a.*, p.name target_name from knock_private.audit_log a left join public.profiles p on p.id = a.target_user
    where qq = '' or lower(a.action) like '%' || qq || '%' or lower(coalesce(a.staff_email, '')) like '%' || qq || '%'
      or lower(coalesce(p.name, '')) like '%' || qq || '%' or lower(coalesce(a.reason, '')) like '%' || qq || '%' or lower(coalesce(a.target, '')) like '%' || qq || '%'
    order by a.at desc limit least(greatest(coalesce(lim, 200), 1), 1000)) x), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff and roles (owner only)

create or replace function public.admin_staff() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('view');
begin
  return jsonb_build_object(
    'staff', (select coalesce(jsonb_agg(row_to_json(x) order by x.created_at), '[]'::jsonb) from (
      select st.* from knock_private.staff st) x),
    'invites', (select coalesce(jsonb_agg(row_to_json(i) order by i.created_at desc), '[]'::jsonb) from knock_private.staff_invites i where i.expires_at > now() and i.used_at is null));
end;
$$;

create or replace function public.admin_invite_staff(email text, role text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('staff');
  em text := lower(trim(coalesce(email, '')));
begin
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'KNOCK:bad|Enter a valid email.'; end if;
  if not knock_private.role_can(role, 'view') or role not in ('owner', 'admin', 'compliance', 'finance', 'support', 'viewer') then raise exception 'KNOCK:bad|Unknown role.'; end if;
  if exists (select 1 from knock_private.staff st where st.email = em and st.active) then raise exception 'KNOCK:bad|That person is already staff.'; end if;
  insert into knock_private.staff_invites (email, role, invited_by) values (em, role, s.user_id)
    on conflict (email) do update set role = excluded.role, invited_by = excluded.invited_by, created_at = now(), expires_at = now() + interval '7 days', used_at = null;
  perform knock_private.audit(s, 'staff.invited', null, em, null, jsonb_build_object('role', role));
end;
$$;

create or replace function public.admin_revoke_invite(email text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('staff');
begin
  update knock_private.staff_invites i set expires_at = now() where i.email = lower(trim(admin_revoke_invite.email));
  perform knock_private.audit(s, 'staff.invite_revoked', null, lower(trim(email)), null);
end;
$$;

create or replace function public.admin_set_staff(staff_id uuid, role text, active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('staff');
  old knock_private.staff;
begin
  select * into old from knock_private.staff where user_id = staff_id;
  if old.user_id is null then raise exception 'KNOCK:not_found|No staff member with that id.'; end if;
  if role not in ('owner', 'admin', 'compliance', 'finance', 'support', 'viewer') then raise exception 'KNOCK:bad|Unknown role.'; end if;
  if staff_id = s.user_id and (role <> 'owner' or not active) then raise exception 'KNOCK:bad|You cannot remove your own owner access.'; end if;
  update knock_private.staff st set role = admin_set_staff.role, active = admin_set_staff.active where st.user_id = staff_id;
  if (select count(*) from knock_private.staff x where x.role = 'owner' and x.active) = 0 then raise exception 'KNOCK:bad|Knock needs at least one owner.'; end if;
  perform knock_private.audit(s, 'staff.changed', staff_id, old.email, null,
    jsonb_build_object('role_from', old.role, 'role_to', role, 'active_from', old.active, 'active_to', active));
end;
$$;

-- Grants (revoke from anon) and the customer email / 2FA lookups are in
-- docs/admin/knock-admin-monday.sql, because they need the SQL editor.

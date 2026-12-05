-- Knock security features (2026-12-05). Applied to Supabase project "knock" (djpvptztfafyawuaqnrf).
-- Devices and login activity, new-device alerts, account freeze, withdrawal address
-- whitelist with a 24 hour cooling period, rules-based holds on risky withdrawals,
-- and server checks that every wallet write comes from a live session that passed 2FA.
--
-- STATUS 2026-12-05: everything here is live EXCEPT the parts in
-- docs/security/knock-security-last-step.sql (instant session delete on device sign-out
-- and freeze, and the password / 2FA change triggers on auth.users and auth.mfa_factors).
-- Until that file is run in the SQL editor, revoke_device / revoke_other_devices /
-- freeze_account only mark devices.revoked_at; the app signs that device out within a minute.

alter table public.profiles
  add column if not exists frozen_at timestamptz,
  add column if not exists frozen_reason text,
  add column if not exists whitelist_only boolean not null default false,
  add column if not exists security_changed_at timestamptz;

create table if not exists public.devices (
  user_id uuid not null references auth.users on delete cascade,
  device_id text not null check (length(device_id) between 8 and 64),
  label text not null default 'Unknown device',
  user_agent text,
  ip text,
  session_id uuid,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (user_id, device_id)
);
create index if not exists devices_session on public.devices (session_id);
alter table public.devices enable row level security;
create policy "own devices" on public.devices for select to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.login_events (
  id bigserial primary key,
  user_id uuid not null references auth.users on delete cascade,
  device_id text,
  label text,
  ip text,
  method text not null default 'password',
  new_device boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists login_events_user on public.login_events (user_id, created_at desc);
alter table public.login_events enable row level security;
create policy "own login events" on public.login_events for select to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.withdrawal_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('bank', 'crypto')),
  label text not null default '',
  bank text,
  account text,
  account_name text,
  asset text,
  chain text,
  address text,
  created_at timestamptz not null default now(),
  active_at timestamptz not null default now() + interval '24 hours',
  removed_at timestamptz
);
create index if not exists withdrawal_addresses_user on public.withdrawal_addresses (user_id) where removed_at is null;
alter table public.withdrawal_addresses enable row level security;
create policy "own withdrawal addresses" on public.withdrawal_addresses for select to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.risk_flags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  tx_id text,
  kind text,
  amount_ngn numeric,
  amount_usd numeric,
  rules text[] not null,
  action text not null check (action in ('hold', 'flag')),
  status text not null default 'open' check (status in ('open', 'released', 'cancelled')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists risk_flags_user on public.risk_flags (user_id, created_at desc);
alter table public.risk_flags enable row level security;
create policy "own risk flags" on public.risk_flags for select to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Helpers. Internal functions live in schema knock_private, which the Data API
-- does not expose and app roles cannot use, so customers cannot call them.

create schema if not exists knock_private;

create or replace function public.knock_session() returns uuid
language sql stable set search_path = '' as $$
  select nullif(auth.jwt()->>'session_id', '')::uuid
$$;

create or replace function public.knock_ip() returns text
language sql stable set search_path = '' as $$
  select nullif(trim(split_part(coalesce(current_setting('request.headers', true)::json->>'x-forwarded-for', ''), ',', 1)), '')
$$;

-- True when the person has no verified 2FA factor, or this session passed it.
create or replace function knock_private.mfa_ok(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = u and f.status = 'verified')
$$;

-- True when this session signed in with a password in the last `secs` seconds.
create or replace function public.recent_password(secs int default 600) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from jsonb_array_elements(coalesce(auth.jwt()->'amr', '[]'::jsonb)) a
    where a->>'method' = 'password' and (a->>'timestamp')::bigint > extract(epoch from now()) - secs)
$$;

create or replace function knock_private.knock_trusted() returns void
language sql volatile set search_path = '' as $$
  select set_config('knock.trusted', '1', true)
$$;

-- Adds an in-app notice to the person's wallet (server write, Realtime pushes it).
create or replace function knock_private.push_notice(u uuid, title text, body text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform knock_private.knock_trusted();
  update public.wallets set writer = 'server', state = jsonb_set(state, '{notices}',
    (jsonb_build_array(jsonb_build_object('id', 'ntc_' || substr(md5(random()::text), 1, 8), 'title', title, 'body', body,
      'at', (extract(epoch from now()) * 1000)::bigint, 'read', false)) || coalesce(state->'notices', '[]'::jsonb)))
  where user_id = u;
end;
$$;

-- Emails a security alert when an email provider is configured (Vault secrets
-- resend_api_key and knock_email_from). Without them, alerts are in-app only.
create or replace function knock_private.send_security_email(u uuid, subject text, body text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  k text; f text; e text;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'resend_api_key';
  select decrypted_secret into f from vault.decrypted_secrets where name = 'knock_email_from';
  select email into e from auth.users where id = u;
  if k is null or f is null or e is null then return false; end if;
  perform net.http_post(url := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || k, 'Content-Type', 'application/json'),
    body := jsonb_build_object('from', f, 'to', jsonb_build_array(e), 'subject', subject, 'text', body));
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Suspicious transaction rules. Returns {action: allow|hold|block, rules[], code, message}.

create or replace function knock_private.risk_assess(u uuid, kind text, amount_ngn numeric, amount_usd numeric, dest jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.profiles;
  usd_ngn constant numeric := 1550; -- rough NGN value of $1 for thresholds only
  v numeric := coalesce(abs(amount_ngn), 0) + coalesce(abs(amount_usd), 0) * usd_ngn;
  rules text[] := '{}';
  d public.devices;
  w public.withdrawal_addresses;
  n int;
  credits numeric;
  dtype text := coalesce(dest->>'type', '');
begin
  select * into p from public.profiles where id = u;
  if p.frozen_at is not null then
    return jsonb_build_object('action', 'block', 'code', 'frozen', 'message', 'Your account is frozen. Unfreeze it in Me > Security to send money.');
  end if;

  if dtype = 'crypto' then
    select * into w from public.withdrawal_addresses a
      where a.user_id = u and a.removed_at is null and a.kind = 'crypto' and a.address = dest->>'address' and a.chain = dest->>'chain'
      order by a.active_at limit 1;
  elsif dtype = 'bank' then
    select * into w from public.withdrawal_addresses a
      where a.user_id = u and a.removed_at is null and a.kind = 'bank' and a.account = dest->>'account' and a.bank = dest->>'bank'
      order by a.active_at limit 1;
  end if;

  -- Whitelist: crypto always; bank when the person switched on "saved accounts only".
  if kind = 'usd_send' or (dtype = 'bank' and p.whitelist_only) then
    if w.id is null then
      return jsonb_build_object('action', 'block', 'code', 'whitelist', 'message',
        case when kind = 'usd_send' then 'You can only send to a saved address. Add it in Me > Security > Withdrawal addresses.'
             else 'Saved accounts only is on. Add this account in Me > Security > Withdrawal addresses first.' end);
    end if;
    if w.active_at > now() then
      return jsonb_build_object('action', 'block', 'code', 'cooling', 'message',
        'This address is new. For your safety you can use it from ' || to_char(w.active_at at time zone 'Africa/Lagos', 'FMDD Mon, HH24:MI') || ' (Lagos time).');
    end if;
  end if;

  if v >= 2000000 then rules := rules || 'large_amount'; end if;

  select * into d from public.devices where user_id = u and session_id = public.knock_session();
  if d.device_id is not null and d.first_seen > now() - interval '24 hours'
     and exists (select 1 from public.devices o where o.user_id = u and o.device_id <> d.device_id and o.first_seen < d.first_seen)
     and v >= 100000 then
    rules := rules || 'new_device';
  end if;

  if p.security_changed_at > now() - interval '24 hours' and v >= 50000 then rules := rules || 'recent_security_change'; end if;

  select count(*) into n from public.transactions t
    where t.user_id = u and t.kind in ('withdrawal', 'usd_cashout', 'usd_send') and t.status <> 'failed' and t.created_at > now() - interval '1 hour';
  if n >= 5 then rules := rules || 'velocity'; end if;

  select coalesce(sum(greatest(t.amount_ngn, 0) + greatest(coalesce(t.amount_usd, 0), 0) * usd_ngn), 0) into credits
    from public.transactions t
    where t.user_id = u and t.kind in ('deposit', 'transfer_in', 'usd_deposit', 'usd_receive', 'usd_onramp') and t.status = 'completed'
      and t.created_at > now() - interval '30 minutes';
  if credits >= 200000 and v >= credits * 0.8 then rules := rules || 'pass_through'; end if;

  if w.id is null and v >= 500000 and dtype = 'bank' and not exists (
    select 1 from public.transactions t where t.user_id = u and t.kind = 'withdrawal' and t.status = 'completed'
      and t.details @> jsonb_build_array(jsonb_build_array('Account', dest->>'account'))) then
    rules := rules || 'new_destination';
  end if;

  return jsonb_build_object('action', case when cardinality(rules) > 0 then 'hold' else 'allow' end, 'rules', to_jsonb(rules));
end;
$$;

-- Called by the app before the confirmation step, so the person sees a block or hold up front.
create or replace function public.assess_withdrawal(kind text, amount_ngn numeric, amount_usd numeric, dest jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'You are signed out. Log in again.'; end if;
  if not knock_private.mfa_ok(auth.uid()) then
    return jsonb_build_object('action', 'block', 'code', 'mfa', 'message', 'Enter your authenticator code to continue.');
  end if;
  return knock_private.risk_assess(auth.uid(), kind, amount_ngn, amount_usd, dest);
end;
$$;

-- ---------------------------------------------------------------------------
-- Wallet guard: every write from the app passes through here.

create or replace function public.wallet_before_update() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.profiles;
  me uuid := auth.uid();
  trusted boolean := coalesce(current_setting('knock.trusted', true), '') = '1';
  old_txs jsonb := coalesce(old.state->'txs', '[]'::jsonb);
  out_txs jsonb := '[]'::jsonb;
  t jsonb;
  o jsonb;
  r jsonb;
  ngn numeric;
  usdv numeric;
  sid uuid := public.knock_session();
begin
  select * into p from public.profiles where id = new.user_id;

  if me is not null and me = new.user_id and not trusted then
    if sid is not null and not exists (select 1 from auth.sessions s where s.id = sid) then
      raise exception 'KNOCK:signed_out|This device was signed out. Log in again.';
    end if;
    if exists (select 1 from public.devices d where d.user_id = me and d.session_id = sid and d.revoked_at is not null) then
      raise exception 'KNOCK:signed_out|This device was signed out. Log in again.';
    end if;
    if not knock_private.mfa_ok(me) then
      raise exception 'KNOCK:mfa|Enter your authenticator code to continue.';
    end if;

    for t in select * from jsonb_array_elements(coalesce(new.state->'txs', '[]'::jsonb)) loop
      o := null;
      select x into o from jsonb_array_elements(old_txs) x where x->>'id' = t->>'id' limit 1;
      if o is not null then
        -- A held transaction only changes on the server (release) or by cancelling it.
        if coalesce((o->>'hold')::boolean, false) and o->>'status' = 'pending'
           and not (t->>'status' = 'failed' and coalesce((t->>'cancelled')::boolean, false)) then
          t := o;
        end if;
      else
        ngn := coalesce((t->>'amount')::numeric, 0);
        usdv := coalesce((t->>'usd')::numeric, 0);
        if (ngn < 0 or usdv < 0) and coalesce(t->>'status', '') <> 'failed' then
          if p.frozen_at is not null then
            raise exception 'KNOCK:frozen|Your account is frozen. Unfreeze it in Me > Security to send money.';
          end if;
          if t->>'kind' in ('withdrawal', 'usd_cashout', 'usd_send') then
            r := knock_private.risk_assess(me, t->>'kind', least(ngn, 0), least(usdv, 0), t->'dest');
            if r->>'action' = 'block' then
              raise exception 'KNOCK:%|%', r->>'code', r->>'message';
            elsif r->>'action' = 'hold' then
              if not (t->>'status' = 'pending' and coalesce((t->>'hold')::boolean, false)) then
                new.writer := 'server';
              end if;
              t := t || jsonb_build_object('status', 'pending', 'hold', true, 'holdRules', r->'rules');
              t := t - 'completeAt';
              insert into public.risk_flags (user_id, tx_id, kind, amount_ngn, amount_usd, rules, action)
              values (me, t->>'id', t->>'kind', ngn, usdv, array(select jsonb_array_elements_text(r->'rules')), 'hold');
            end if;
          end if;
        end if;
      end if;
      out_txs := out_txs || jsonb_build_array(t);
    end loop;
    new.state := jsonb_set(new.state, '{txs}', out_txs);
  end if;

  new.state := new.state || jsonb_build_object('tier', p.tier, 'accountNumber', p.account_number,
    'frozenAt', case when p.frozen_at is null then null else (extract(epoch from p.frozen_at) * 1000)::bigint end,
    'whitelistOnly', p.whitelist_only);
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Devices and login activity

create or replace function public.record_login(device_id text, label text, method text default 'password', user_agent text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  existed boolean;
  others boolean;
  ip text := public.knock_ip();
  lbl text := left(coalesce(nullif(trim(label), ''), 'Unknown device'), 60);
begin
  if me is null then raise exception 'You are signed out. Log in again.'; end if;
  if device_id is null or length(device_id) not between 8 and 64 then raise exception 'Bad device id.'; end if;
  select true into existed from public.devices d where d.user_id = me and d.device_id = record_login.device_id;
  select true into others from public.devices d where d.user_id = me and d.device_id <> record_login.device_id limit 1;
  insert into public.devices as d (user_id, device_id, label, user_agent, ip, session_id)
  values (me, device_id, lbl, left(user_agent, 300), ip, public.knock_session())
  on conflict (user_id, device_id) do update set label = excluded.label, user_agent = excluded.user_agent, ip = excluded.ip,
    session_id = excluded.session_id, last_seen = now(), revoked_at = null;
  insert into public.login_events (user_id, device_id, label, ip, method, new_device)
  values (me, device_id, lbl, ip, left(coalesce(method, 'password'), 20), coalesce(not existed, true) and coalesce(others, false));
  if coalesce(not existed, true) and coalesce(others, false) then
    perform knock_private.push_notice(me, 'New sign-in on ' || lbl,
      'Someone signed in to your Knock account on a new device' || coalesce(' (IP ' || ip || ')', '') ||
      '. If this was not you, freeze your account in Me > Security and change your password.');
    perform knock_private.send_security_email(me, 'New sign-in to your Knock account',
      'Your Knock account was just signed in on ' || lbl || coalesce(' (IP ' || ip || ')', '') || ' at ' ||
      to_char(now() at time zone 'Africa/Lagos', 'DD Mon YYYY HH24:MI') || ' Lagos time.' || chr(10) || chr(10) ||
      'If this was you, there is nothing to do. If it was not, open Knock, go to Me > Security, freeze your account and change your password.');
  end if;
  return jsonb_build_object('new_device', coalesce(not existed, true) and coalesce(others, false));
end;
$$;

-- Keeps last-seen fresh and tells a signed-out device to leave.
create or replace function public.device_ping(device_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  sid uuid := public.knock_session();
  d public.devices;
begin
  if me is null then return jsonb_build_object('revoked', true); end if;
  select * into d from public.devices x where x.user_id = me and x.device_id = device_ping.device_id;
  if (sid is not null and not exists (select 1 from auth.sessions s where s.id = sid)) or d.revoked_at is not null then
    return jsonb_build_object('revoked', true);
  end if;
  update public.devices x set last_seen = now(), session_id = coalesce(sid, x.session_id), ip = coalesce(public.knock_ip(), x.ip)
    where x.user_id = me and x.device_id = device_ping.device_id;
  return jsonb_build_object('revoked', false, 'known', d.device_id is not null);
end;
$$;

create or replace function public.revoke_device(device_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  d public.devices;
begin
  if me is null then raise exception 'You are signed out. Log in again.'; end if;
  if not knock_private.mfa_ok(me) then raise exception 'Enter your authenticator code to continue.'; end if;
  select * into d from public.devices x where x.user_id = me and x.device_id = revoke_device.device_id;
  if d.device_id is null then raise exception 'We could not find that device.'; end if;
  if d.session_id = public.knock_session() then raise exception 'This is the device you are using. Log out instead.'; end if;
  if d.session_id is not null then delete from auth.sessions s where s.id = d.session_id and s.user_id = me; end if;
  update public.devices x set revoked_at = now() where x.user_id = me and x.device_id = revoke_device.device_id;
end;
$$;

create or replace function public.revoke_other_devices() returns int
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  sid uuid := public.knock_session();
  n int;
begin
  if me is null then raise exception 'You are signed out. Log in again.'; end if;
  if not knock_private.mfa_ok(me) then raise exception 'Enter your authenticator code to continue.'; end if;
  delete from auth.sessions s where s.user_id = me and s.id is distinct from sid;
  get diagnostics n = row_count;
  update public.devices x set revoked_at = now() where x.user_id = me and x.session_id is distinct from sid and x.revoked_at is null;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Account freeze

create or replace function public.freeze_account(reason text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  sid uuid := public.knock_session();
begin
  if me is null then raise exception 'You are signed out. Log in again.'; end if;
  update public.profiles set frozen_at = coalesce(frozen_at, now()), frozen_reason = left(coalesce(reason, ''), 200) where id = me;
  -- Sign out every other device straight away.
  delete from auth.sessions s where s.user_id = me and s.id is distinct from sid;
  update public.devices x set revoked_at = now() where x.user_id = me and x.session_id is distinct from sid and x.revoked_at is null;
  perform knock_private.push_notice(me, 'Your account is frozen', 'Nothing can leave your account and other devices were signed out. Money can still come in.');
  perform knock_private.send_security_email(me, 'Your Knock account is frozen',
    'Your Knock account was frozen at ' || to_char(now() at time zone 'Africa/Lagos', 'DD Mon YYYY HH24:MI') || ' Lagos time. ' ||
    'No money can leave it until you unfreeze it with your password and PIN. If you did not do this, contact Knock support.');
end;
$$;

create or replace function public.unfreeze_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'You are signed out. Log in again.'; end if;
  if not public.recent_password(600) then raise exception 'Confirm your password to unfreeze.'; end if;
  if not knock_private.mfa_ok(me) then raise exception 'Enter your authenticator code to continue.'; end if;
  update public.profiles set frozen_at = null, frozen_reason = null where id = me;
  perform knock_private.push_notice(me, 'Your account is unfrozen', 'You can send and withdraw again.');
end;
$$;

-- ---------------------------------------------------------------------------
-- Withdrawal address whitelist

create or replace function public.add_withdrawal_address(kind text, label text, bank text default null, account text default null,
  account_name text default null, asset text default null, chain text default null, address text default null)
returns public.withdrawal_addresses language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.profiles;
  rec public.withdrawal_addresses;
begin
  if me is null then raise exception 'You are signed out. Log in again.'; end if;
  if not knock_private.mfa_ok(me) then raise exception 'Enter your authenticator code to continue.'; end if;
  select * into p from public.profiles where id = me;
  if p.frozen_at is not null then raise exception 'Your account is frozen. Unfreeze it first.'; end if;
  if (select count(*) from public.withdrawal_addresses a where a.user_id = me and a.removed_at is null) >= 20 then
    raise exception 'You can save up to 20 addresses. Remove one first.';
  end if;
  if kind = 'bank' then
    if account !~ '^\d{10}$' then raise exception 'Account numbers are 10 digits.'; end if;
    if coalesce(bank, '') = '' then raise exception 'Choose a bank.'; end if;
  elsif kind = 'crypto' then
    if asset not in ('USDT', 'USDC') then raise exception 'Choose USDT or USDC.'; end if;
    if chain = 'Tron' and address !~ '^T[1-9A-HJ-NP-Za-km-z]{33}$' then raise exception 'That is not a Tron address. Tron addresses start with T and have 34 characters.'; end if;
    if chain in ('Ethereum', 'Base') and address !~ '^0x[0-9a-fA-F]{40}$' then raise exception 'That is not an % address. It starts with 0x and has 42 characters.', chain; end if;
    if chain not in ('Tron', 'Ethereum', 'Base') then raise exception 'Choose a network.'; end if;
  else
    raise exception 'Unknown address type.';
  end if;
  if exists (select 1 from public.withdrawal_addresses a where a.user_id = me and a.removed_at is null and a.kind = add_withdrawal_address.kind
      and coalesce(a.account, '') = coalesce(add_withdrawal_address.account, '') and coalesce(a.bank, '') = coalesce(add_withdrawal_address.bank, '')
      and coalesce(a.address, '') = coalesce(add_withdrawal_address.address, '') and coalesce(a.chain, '') = coalesce(add_withdrawal_address.chain, '')) then
    raise exception 'You already saved this address.';
  end if;
  insert into public.withdrawal_addresses (user_id, kind, label, bank, account, account_name, asset, chain, address, active_at)
  values (me, kind, left(coalesce(label, ''), 40), bank, account, left(account_name, 80), asset, chain, address,
    now() + interval '24 hours') -- cooling period
  returning * into rec;
  perform knock_private.push_notice(me, 'New withdrawal address saved',
    coalesce(nullif(rec.label, ''), coalesce(rec.address, rec.account)) || ' can be used from ' ||
    to_char(rec.active_at at time zone 'Africa/Lagos', 'FMDD Mon, HH24:MI') || ' (Lagos time). If you did not add it, remove it and freeze your account.');
  perform knock_private.send_security_email(me, 'New withdrawal address on your Knock account',
    'A new withdrawal address was added to your Knock account: ' || coalesce(rec.address, rec.account) ||
    '. It can be used after a 24 hour safety wait. If this was not you, open Knock, remove it in Me > Security and freeze your account.');
  return rec;
end;
$$;

create or replace function public.remove_withdrawal_address(id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'You are signed out. Log in again.'; end if;
  update public.withdrawal_addresses a set removed_at = now() where a.id = remove_withdrawal_address.id and a.user_id = auth.uid() and a.removed_at is null;
end;
$$;

create or replace function public.set_whitelist_only(on_ boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'You are signed out. Log in again.'; end if;
  if not knock_private.mfa_ok(me) then raise exception 'Enter your authenticator code to continue.'; end if;
  if not on_ and not public.recent_password(600) then raise exception 'Confirm your password to turn this off.'; end if;
  update public.profiles set whitelist_only = on_ where id = me;
  perform knock_private.knock_trusted();
  update public.wallets set writer = 'server', state = state where user_id = me;
end;
$$;

-- ---------------------------------------------------------------------------
-- Holds: the customer can cancel a held withdrawal (money comes back). Only staff
-- (service role, Knock Admin) can release one.

create or replace function public.cancel_held(tx_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  st jsonb;
  t jsonb;
  out_txs jsonb := '[]'::jsonb;
  found boolean := false;
begin
  if me is null then raise exception 'You are signed out. Log in again.'; end if;
  perform knock_private.knock_trusted();
  select state into st from public.wallets where user_id = me for update;
  for t in select * from jsonb_array_elements(coalesce(st->'txs', '[]'::jsonb)) loop
    if t->>'id' = tx_id and coalesce((t->>'hold')::boolean, false) and t->>'status' = 'pending' then
      found := true;
      st := jsonb_set(st, '{balance}', to_jsonb(round(coalesce((st->>'balance')::numeric, 0) - least(coalesce((t->>'amount')::numeric, 0), 0), 2)));
      st := jsonb_set(st, '{usd}', to_jsonb(round(coalesce((st->>'usd')::numeric, 0) - least(coalesce((t->>'usd')::numeric, 0), 0), 2)));
      t := t || jsonb_build_object('status', 'failed', 'cancelled', true, 'hold', false);
    end if;
    out_txs := out_txs || jsonb_build_array(t);
  end loop;
  if not found then raise exception 'This payment is no longer on hold.'; end if;
  st := jsonb_set(st, '{txs}', out_txs);
  update public.wallets set state = st, writer = 'server' where user_id = me returning state into st;
  update public.risk_flags set status = 'cancelled', resolved_at = now() where user_id = me and risk_flags.tx_id = cancel_held.tx_id and status = 'open';
  return st;
end;
$$;

create or replace function knock_private.staff_release_hold(u uuid, tx_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  st jsonb;
  t jsonb;
  out_txs jsonb := '[]'::jsonb;
begin
  perform knock_private.knock_trusted();
  select state into st from public.wallets where user_id = u for update;
  for t in select * from jsonb_array_elements(coalesce(st->'txs', '[]'::jsonb)) loop
    if t->>'id' = tx_id and coalesce((t->>'hold')::boolean, false) and t->>'status' = 'pending' then
      t := t || jsonb_build_object('status', 'completed', 'hold', false, 'released', true);
    end if;
    out_txs := out_txs || jsonb_build_array(t);
  end loop;
  update public.wallets set state = jsonb_set(st, '{txs}', out_txs), writer = 'server' where user_id = u;
  update public.risk_flags set status = 'released', resolved_at = now() where user_id = u and risk_flags.tx_id = staff_release_hold.tx_id and status = 'open';
  perform knock_private.push_notice(u, 'Payment released', 'Our security check is done and your payment is on its way.');
end;
$$;

-- ---------------------------------------------------------------------------
-- Security changes (password, 2FA removed) start a 24 hour watch on withdrawals.

create or replace function knock_private.note_security_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'users' then
    if new.encrypted_password is distinct from old.encrypted_password and old.encrypted_password is not null then
      update public.profiles set security_changed_at = now() where id = new.id;
      perform knock_private.push_notice(new.id, 'Your password was changed', 'If this was not you, freeze your account in Me > Security now and contact support.');
      perform knock_private.send_security_email(new.id, 'Your Knock password was changed', 'Your Knock password was just changed. If this was not you, freeze your account in Me > Security and contact support.');
    end if;
    return new;
  end if;
  -- mfa_factors delete
  if old.status = 'verified' then
    update public.profiles set security_changed_at = now() where id = old.user_id;
    perform knock_private.push_notice(old.user_id, 'Two-step login was turned off', 'If this was not you, freeze your account in Me > Security now.');
  end if;
  return old;
end;
$$;

create trigger knock_password_changed after update of encrypted_password on auth.users
  for each row execute function knock_private.note_security_change();
create trigger knock_mfa_removed after delete on auth.mfa_factors
  for each row execute function knock_private.note_security_change();

-- ---------------------------------------------------------------------------
-- Grants: customer functions refuse anyone who is not signed in (auth.uid() is null).
-- Internal helpers sit in knock_private, so nothing needs revoking.

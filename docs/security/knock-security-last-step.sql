-- Knock security: last step (makes device sign-out instant and adds password / 2FA change alerts). Paste all of this into Supabase > project "knock" > SQL Editor > New query, then press Run.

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

drop trigger if exists knock_password_changed on auth.users;
drop trigger if exists knock_mfa_removed on auth.mfa_factors;
create trigger knock_password_changed after update of encrypted_password on auth.users
  for each row execute function knock_private.note_security_change();
create trigger knock_mfa_removed after delete on auth.mfa_factors
  for each row execute function knock_private.note_security_change();

-- After Run, it should say "Success. No rows returned".

-- Tidy-up: these functions already refuse signed-out callers; this removes the anon grant too.
revoke execute on function public.add_withdrawal_address(text,text,text,text,text,text,text,text),
  public.assess_withdrawal(text,numeric,numeric,jsonb), public.cancel_held(text),
  public.device_ping(text), public.freeze_account(text), public.record_login(text,text,text,text),
  public.remove_withdrawal_address(uuid), public.revoke_device(text), public.revoke_other_devices(),
  public.set_whitelist_only(boolean), public.unfreeze_account() from anon, public;
grant execute on function public.add_withdrawal_address(text,text,text,text,text,text,text,text),
  public.assess_withdrawal(text,numeric,numeric,jsonb), public.cancel_held(text),
  public.device_ping(text), public.freeze_account(text), public.record_login(text,text,text,text),
  public.remove_withdrawal_address(uuid), public.revoke_device(text), public.revoke_other_devices(),
  public.set_whitelist_only(boolean), public.unfreeze_account() to authenticated;

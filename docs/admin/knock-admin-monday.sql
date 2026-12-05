-- Knock Admin: the last database step. Paste ALL of this into the Supabase SQL editor
-- for project "knock" (djpvptztfafyawuaqnrf) and press Run. Safe to run twice.
--
-- What it adds:
--  1. Customer email, last sign-in and 2-step status in Knock Admin (these live in
--     Supabase's sign-in tables, which only the SQL editor can open to functions).
--  2. Search customers by email.
--  3. 2-step status on the Staff page.
--  4. Locks every admin_* function so only signed-in accounts can even call it
--     (they already refuse anyone who is not staff with 2-step sign-in).

create or replace function public.admin_user_auth(u uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('view');
begin
  return (select jsonb_build_object('email', us.email, 'last_sign_in_at', us.last_sign_in_at, 'email_confirmed_at', us.email_confirmed_at,
      'has_2fa', exists (select 1 from auth.mfa_factors f where f.user_id = us.id and f.status = 'verified'))
    from auth.users us where us.id = u);
end;
$$;

create or replace function public.admin_find_email(q text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('view');
begin
  if length(trim(coalesce(q, ''))) < 3 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', us.id, 'email', us.email)) from (
    select id, email from auth.users where lower(email) like '%' || lower(trim(q)) || '%' limit 20) us), '[]'::jsonb);
end;
$$;

create or replace function public.admin_staff_2fa() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s knock_private.staff := knock_private.staff_guard('view');
begin
  return coalesce((select jsonb_object_agg(st.user_id, exists (select 1 from auth.mfa_factors f where f.user_id = st.user_id and f.status = 'verified'))
    from knock_private.staff st), '{}'::jsonb);
end;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'admin\_%' loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;

-- Check: this should list admin functions with "authenticated" only.
select p.proname, p.proacl from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'admin\_%' order by 1;

-- 5. First owner: replace the email with the owner's Knock sign-in email.
-- insert into knock_private.staff (user_id, email, name, role)
-- select u.id, lower(u.email), coalesce(p.name, ''), 'owner'
-- from auth.users u left join public.profiles p on p.id = u.id
-- where lower(u.email) = 'owner@example.com'
-- on conflict (user_id) do update set role = 'owner', active = true;

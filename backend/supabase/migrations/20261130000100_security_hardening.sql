-- Security hardening (audit, 30 Nov 2026).
--
-- 1. Crypto withdrawals are sent to the provider as a USD amount
--    (BreetAdapter.withdrawCrypto amountUsd), so one reserved in NGN would
--    debit N naira but send N dollars of crypto (about 1,500x more). The
--    customer API refuses non-USD crypto withdrawals and the send step
--    (CryptoService.submitWithdrawal) releases any that reach it, so nothing
--    is ever sent. Business payouts from an NGN balance need an NGN->USD
--    conversion step before crypto payouts can go live (see SECURITY_AUDIT.md).
-- 2. Who bears the provider fee is reported by the provider (webhook meta),
--    never chosen by the client. A client-supplied fee_bearer = 'business'
--    would otherwise make Knock pay the provider fee when the webhook omits it.
-- 3. Row level security on the tables that were created without it (business
--    webhook endpoints hold signing secrets).
-- 4. Views run with the caller's rights, so RLS on the tables applies to them.
-- 5. Functions in schema knock are not executable by PUBLIC / anon /
--    authenticated. Postgres grants EXECUTE to PUBLIC by default; if the
--    schema were ever exposed through the Data API, every ledger function
--    would be callable by any signed-in user. The API connects as the schema
--    owner (postgres), which keeps its access.

-- ---------------------------------------------------------------------------
-- 2. Withdrawal guard
-- ---------------------------------------------------------------------------
create or replace function knock.guard_withdrawal_insert() returns trigger
language plpgsql as $$
begin
  if new.purpose = 'customer' then
    new.fee_bearer := null;  -- set later from the provider's own report
  end if;
  return new;
end $$;

drop trigger if exists provider_withdrawals_guard on knock.provider_withdrawals;
create trigger provider_withdrawals_guard before insert on knock.provider_withdrawals
  for each row execute function knock.guard_withdrawal_insert();

-- ---------------------------------------------------------------------------
-- 3. RLS on the remaining tables (service role only; no client policies)
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['assets','fee_schedule','tier_limits','business_webhook_endpoints','business_webhook_events',
    'business_webhook_deliveries','business_webhook_event_types'] loop
    execute format('alter table knock.%I enable row level security', t);
    execute format('revoke all on knock.%I from public', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Views use the caller's rights (Postgres 15+)
-- ---------------------------------------------------------------------------
do $$
declare v text;
begin
  foreach v in array array['account_balances','allocation_state','crypto_withdrawals','bank_withdrawals','customer_crypto_activity',
    'holder_transactions','business_customers'] loop
    execute format('alter view knock.%I set (security_invoker = true)', v);
    execute format('revoke all on knock.%I from public', v);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5. No direct client access to schema knock
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema knock from public;
alter default privileges in schema knock revoke execute on functions from public;
do $$
declare r text;
begin
  foreach r in array array['anon','authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on all tables in schema knock from %I', r);
      execute format('revoke all on all sequences in schema knock from %I', r);
      execute format('revoke execute on all functions in schema knock from %I', r);
      execute format('revoke usage on schema knock from %I', r);
    end if;
  end loop;
end $$;

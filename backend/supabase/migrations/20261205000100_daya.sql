-- Daya as Knock's crypto provider (replaces Breet for crypto; 9PSB stays the
-- Naira partner). Additive only: the provider-independent tables from 0300 /
-- 0400 are reused with provider = 'daya'.
--
--   * provider_customers: Knock user -> provider customer id (Daya needs a
--     customer on every funding account).
--   * provider_onramps: one row per "buy with naira" request, i.e. a Daya
--     TEMPORARY NGN_VIRTUAL_ACCOUNT funding account at a locked BUY rate.
--     pay_amount is Daya's response amount, kept as the exact text Daya sent:
--     it is shown to the customer as-is and never recomputed or rounded.
--   * deposit_row: a deposit into an onramp account is matched to the onramp
--     (by funding account id) when it is not a known crypto address. The
--     credit itself still goes through knock.complete_crypto_deposit, so the
--     ledger rules (one entry, idempotent on the provider deposit id, provider
--     verification first) are unchanged.
set search_path = knock, public;

create table if not exists knock.provider_customers (
  provider             text not null,
  user_id              uuid not null references knock.profiles(id),
  provider_customer_id text not null,
  created_at           timestamptz not null default now(),
  primary key (provider, user_id),
  unique (provider, provider_customer_id)
);

create table if not exists knock.provider_onramps (
  id                    uuid primary key default gen_random_uuid(),
  knock_reference       text not null unique default knock.new_ref('KON'),
  idempotency_key       text not null,
  user_id               uuid not null references knock.profiles(id),
  provider              text not null,
  provider_funding_account_id text unique,
  status                text not null default 'creating' check (status in ('creating','pending','awaiting_payment','failed','disabled')),
  request_amount_ngn    numeric(20,2) not null check (request_amount_ngn > 0),
  pay_amount            text,           -- Daya's response amount, verbatim
  target_asset          text not null check (target_asset in ('USDC','USDT')),
  rate_id               text,
  rate                  numeric,
  rate_expires_at       timestamptz,
  bank_name             text,
  bank_code             text,
  account_number        text,
  account_name          text,
  instruction_provider  text,
  provider_availability jsonb,
  expires_at            timestamptz,
  last_error            text,
  raw                   jsonb,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (user_id, idempotency_key)
);
create index if not exists provider_onramps_user on knock.provider_onramps (user_id, created_at desc);

alter table knock.crypto_deposits add column if not exists onramp_id uuid references knock.provider_onramps(id);

alter table knock.provider_customers enable row level security;
alter table knock.provider_onramps enable row level security;
revoke all on knock.provider_customers from public;
revoke all on knock.provider_onramps from public;

-- Deposits: crypto address first (unchanged), then a Daya onramp account.
create or replace function knock.deposit_row(p_provider text, p_trade text, p jsonb) returns knock.crypto_deposits
language plpgsql as $$
declare d knock.crypto_deposits; a record; o record;
begin
  select * into d from knock.crypto_deposits where provider = p_provider and provider_trade_id = p_trade for update;
  if found then return d; end if;
  select * into a from knock.provider_wallet_addresses
  where provider = p_provider and (address = p->>'destination_address' or provider_address_id = p->>'wallet_id')
  limit 1;
  if found then
    insert into knock.crypto_deposits (user_id, address_id, provider, provider_trade_id, asset_id, symbol, network)
    values (a.user_id, a.id, p_provider, p_trade, coalesce(p->>'asset', a.asset_id), a.symbol, a.network)
    on conflict (provider, provider_trade_id) do nothing;
  else
    select * into o from knock.provider_onramps
    where provider = p_provider and provider_funding_account_id = p->>'wallet_id' and p->>'wallet_id' is not null;
    if not found then
      perform knock.fail('unknown_address', format('trade %s is for an address Knock does not know', p_trade));
    end if;
    insert into knock.crypto_deposits (user_id, address_id, provider, provider_trade_id, asset_id, symbol, network, onramp_id)
    values (o.user_id, null, p_provider, p_trade, 'NGN', 'NGN', 'NGN_VIRTUAL_ACCOUNT', o.id)
    on conflict (provider, provider_trade_id) do nothing;
  end if;
  select * into d from knock.crypto_deposits where provider = p_provider and provider_trade_id = p_trade for update;
  return d;
end $$;
revoke execute on function knock.deposit_row(text, text, jsonb) from public;

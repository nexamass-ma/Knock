# Daya integration (crypto provider)

Status: built against docs.daya.co as read on 2026-12-05, tested against a Daya-shaped
mock (`backend/test/daya-mock.ts`). **No Daya account, key or sandbox has been used yet.**
Daya replaces Breet as Knock's crypto provider (Chanor, 2026-12-05). 9PSB stays the Naira
partner. Breet's code is still in the repo (`KNOCK_CRYPTO_PROVIDER=breet`) and can be
removed in a follow-up.

## What Knock does with Daya

| Customer action | Daya resource | Settles to | Knock ledger |
| - | - | - | - |
| Receive USDC/USDT | PERMANENT `CRYPTO_ADDRESS` funding account per customer, asset and chain | `INTERNAL_BALANCE` (Knock's Daya USD balance) | Credit the customer's USD wallet with the deposit's `customer_amount` on a verified `deposit.completed` |
| Buy with naira | TEMPORARY `NGN_VIRTUAL_ACCOUNT` funding account with a fresh BUY `rate_id` | `INTERNAL_BALANCE` | Same as above |
| Send USDC/USDT out | `POST /v1/transfers` (USD to `CRYPTO_ADDRESS`), `reference` = Knock reference, same value as `Idempotency-Key` | Daya withdrawal balance | Reserve, then complete or release on `transfer.*` |
| Sell for naira | Quote only (`POST /v1/quotes`, SELL) | Not built | Decision needed (see below) |

Knock keeps its own ledger. Daya's merchant balance is one pooled account; every customer
amount lives in Knock's ledger, credited only after the worker re-reads the deposit from
`GET /v1/deposits/{id}` and Daya confirms the same state.

## Code

- `backend/src/crypto/daya/config.ts`: environment-separated config.
- `backend/src/crypto/daya/adapter.ts`: the only code that calls Daya. Implements the
  existing `CryptoProvider` interface plus rates, quotes, fees, chains, banks, customers,
  funding accounts and sandbox deposits.
- `backend/src/crypto/daya/onramp.ts`: Daya customers, naira onramps, quotes, bank lookup.
- `backend/supabase/migrations/20261205000100_daya.sql`: `provider_customers`,
  `provider_onramps`, and `deposit_row` matching onramp deposits by funding account id.
- `backend/src/crypto/main.ts`: `KNOCK_CRYPTO_PROVIDER=daya` (default).
- Tests: `backend/test/daya.test.ts` (23 tests), run with the rest via `npm test`.

## Configuration (server-side only)

| Variable | Notes |
| - | - |
| `KNOCK_ENV` | `sandbox` (default) or `production` |
| `DAYA_SANDBOX_API_KEY` / `DAYA_PRODUCTION_API_KEY` | Must start `daya_sk_test_` / `daya_sk_live_` (or legacy `daya_stg_` / `daya_prd_`). A wrong-environment key refuses to start. |
| `DAYA_SANDBOX_WEBHOOK_SECRET` / `DAYA_PRODUCTION_WEBHOOK_SECRET` | HMAC secret; `_WEBHOOK_SECRET_PREVIOUS` for rotation |
| `DAYA_PRODUCTION_CONFIRM` | Must be `i-understand-real-funds` in production |
| `DAYA_SANDBOX_BASE_URL` | Optional, sandbox only (for a local mock). Production is always `https://api.daya.co` |
| `DAYA_<ENV>_WEBHOOK_IPS` | Optional source-IP allowlist, once Daya publishes its IPs |
| `DAYA_DEVELOPER_FEE_PERCENT` | Daya `developer_fee.percentage`, default `0` |

Separate sandbox and production variable names (rather than one `DAYA_API_KEY`) follow the
existing Breet pattern, so a sandbox deployment can never pick up a live key.

Key permissions needed: `read`, `write`, and `withdraw` (transfers).

## Rules the code enforces

- `X-Api-Key` on every call; `X-Idempotency-Key` (and `Idempotency-Key`) on every create.
  Funding-account creates use deterministic keys, so a retry returns the original account.
- Money-moving POSTs (transfers) are sent once. A timeout, 5xx, 503 `INTEGRATION_FAILED` or
  409 is "unknown" and is resolved from `GET /v1/transfers` by our reference, never resent.
- Webhooks: `X-Daya-Signature` = lowercase hex HMAC-SHA256 of the raw body, compared in
  constant time, before anything is stored. Stored, acknowledged with 200, processed later.
  Deduplicated by event `id`.
- Credit only on `COMPLETED`/`SETTLED` with settlement complete and `settlement_mode`
  `INTERNAL_BALANCE`. Any other settlement mode goes to review and is never credited.
- Credit `customer_amount` (falls back to `settled_amount`), truncated to cents. The sub-cent
  remainder stays in Knock's Daya balance and shows up in reconciliation.
- `REQUIRES_REVIEW` holds the deposit and raises a risk flag. `FAILED` credits nothing.
  `REVERSED` after a credit stops the event for staff; no automatic debit.
- Onramps: a fresh BUY `rate_id` per account; the customer is shown Daya's response `amount`
  verbatim (it includes the collection charge), never the request amount. Bank details are
  shown only for an `ACTIVE` instruction, and only while the window is open.
- `GET /v1/supported-chains` and `GET /v1/fees` are read at runtime (assets synced every
  15 minutes; fees and quotes fetched per request). Nothing is hard-coded.
- Rate limit: one shared Postgres counter for the key (90/minute, under Daya's 100).

## Customer API added (for the web app to call later)

All need the Supabase session token.

- `GET /v1/crypto/chains`, `GET /v1/crypto/fees`
- `GET /v1/crypto/onramps/quote?amount_ngn=&asset=`
- `POST /v1/crypto/onramps` `{amount_ngn, asset}` with `Idempotency-Key`
- `GET /v1/crypto/onramps`, `GET /v1/crypto/onramps/{id}`
- `GET /v1/crypto/offramps/quote?amount=&asset=&chain=`
- `GET /v1/banks`, `POST /v1/banks/resolve`
- Existing: `GET /v1/crypto/assets`, `POST /v1/crypto/addresses` (asset ids look like
  `USDC_ETHEREUM`), `GET /v1/crypto/activity`, `POST /v1/withdrawals`.

## Decisions for Chanor

1. **Selling crypto for naira.** Daya can pay naira straight to a bank (`NGN_PAYOUT`) or
   into a Daya-held customer naira balance, but both bypass the Knock wallet that 9PSB holds.
   The alternative is to credit USD in Knock and convert to naira inside Knock (needs a
   NGN/USD treasury flow with 9PSB). Not built until you pick one.
2. **Knock's fee.** Use Daya's `developer_fee` percentage (kept in Knock's Daya balance), or
   Knock's own fee schedule (currently zero). Flat fees are not possible through Daya.
3. **Customer emails.** Daya needs an email per customer. The code reads it from Supabase
   auth; users without an email cannot use crypto until they add one.

## Questions for Daya

1. Sandbox invite and dashboard access for Knock; which email should receive it?
2. KYB requirements and timeline for production keys; app activation (`APP_PAUSED`).
3. Webhook source IPs to allowlist, retry count and schedule, and whether events can be
   re-sent from the dashboard or API.
4. Full enum lists for deposit `status`, `settlement_status`, `flag_code` and transfer
   `status` (the docs show `RECEIVED/PROCESSING/REQUIRES_REVIEW/COMPLETED/FAILED/REVERSED`
   and `SETTLED` in places). Is `SETTLED` ever a deposit status?
5. Is `customer_amount` always present on completed deposits, or only when a developer fee is
   set? Precision of USD amounts (we credit cents and keep the remainder)?
6. Does `GET /v1/funding-accounts` accept a `rail` filter and page/limit?
7. Do Knock customers need Tier 1 KYC with Daya for permanent crypto addresses, or only for
   permanent NGN accounts? Can Knock's own KYC (via its KYC partner) be relied on?
8. Treasury: is the collection-to-withdrawal balance move (`POST /v1/merchant/balance/transfer`)
   needed before every transfer, and can it be automated?
9. Per-merchant funding-account creation quota for Knock's expected volume.
10. Daya's licensing in Nigeria and the regulatory position for a partner like Knock.

## Testing in Daya's sandbox (once keys exist)

1. Set `DAYA_SANDBOX_API_KEY`, `DAYA_SANDBOX_WEBHOOK_SECRET`, point the dashboard webhook at
   `https://<backend>/webhooks/daya`.
2. Create a USDC address (sandbox is Ethereum only), then
   `POST /v1/sandbox/deposits {funding_account_id, scenario: "COMPLETED"}`.
3. Try `PROCESSING`, `REQUIRES_REVIEW` and `FAILED`, and an onramp paid within its window.
4. Bank resolve fixture: bank `044`, account `0690000031`.

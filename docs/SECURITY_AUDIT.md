# Knock security audit (30 November 2026)

Scope: everything on `claude/project-thread-446gfl` (the newest branch, which contains the
customer app, Payment Links, the Breet crypto integration, Knock Business and Knock Admin):

- Flutter customer app (`lib/`, `android/`, `ios/`)
- Backend services (`backend/src/`): crypto API and Breet webhooks, Payment Links, the Knock Business / Admin API
- Supabase Postgres schema (`backend/supabase/migrations/`): ledger, RLS, permission functions
- Web dashboards (`dashboard/`): Knock Business, Knock Admin, hosted checkout, Vercel config
- CI (`.github/workflows/`), git history on every branch, dependencies

Nothing is deployed with real money yet, so none of the findings below has been exploited.
No leaked API keys were found, so nothing needs rotating.

## Findings, most serious first

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | Critical | Crypto payouts in naira would send dollars | Fixed in code; one product decision needed |
| 2 | High | Seven database tables had no row level security, including webhook signing secrets | Fixed |
| 3 | High | Every ledger function was executable by any database role; views skipped RLS | Fixed |
| 4 | Medium | A customer could choose who pays the provider's withdrawal fee | Fixed |
| 5 | Medium | No per-customer rate limit on the crypto API | Fixed |
| 6 | Medium | Dashboard pages could be framed (clickjacking) and had no CSP or HSTS | Fixed |
| 7 | Medium | Knock Admin is served from the same site as Knock Business | Needs you |
| 8 | Medium | The Android signing key and its password are in the repo | Prototype only; store path added |
| 9 | Low | Webhook SSRF guard missed some IPv6 forms | Fixed |
| 10 | Low | In-memory rate limiter never forgot old keys | Fixed |
| 11 | Low | Vite dev server vulnerability (development only) | Fixed |
| 12 | Low | `.gitignore` did not exclude `.env` files | Fixed |
| 13 | Low | Backend trusts the legacy shared Supabase JWT secret | Recommendation |
| 14 | Info | The in-app sandbox server is demo-grade by design | Note |

### 1. Crypto payouts in naira would send dollars (Critical)

Breet's crypto withdrawal call takes an amount in US dollars. Our code sends
`amount_minor / 100` as that dollar amount, whatever currency the withdrawal was booked in.
Knock Business payouts are booked in naira, so a ₦1,200,000 payout would have reserved
₦1.2m from the ledger and asked Breet to send **$1,200,000** of USDT. The customer
withdrawal API also accepted any currency for crypto.

Fixed:
- The customer API refuses crypto withdrawals that are not in USD, and checks the amount is a whole positive number (`backend/src/crypto/service.ts`).
- The send step (`CryptoService.submitWithdrawal`) refuses to send any crypto withdrawal not booked in USD and releases the reserved funds, whoever created it. Nothing wrong can reach Breet.

**Needs your decision:** business crypto payouts from a naira balance need a conversion step
(an NGN→USD quote from Breet, shown to the business and locked before approval) before
`business.crypto_payouts` is switched on. Until then, real crypto payouts from naira are
blocked by the server. The browser preview still shows the flow because it simulates Breet.

### 2. Tables without row level security (High)

`business_webhook_endpoints` (holds every business's webhook signing secret),
`business_webhook_events`, `business_webhook_deliveries`, `business_webhook_event_types`,
`assets`, `fee_schedule` and `tier_limits` were created after the RLS blocks ran, so they had
none. If the `knock` schema were ever exposed through Supabase's Data API, any signed-in user
could have read every business's webhook secret and forged Knock webhooks to them.

Fixed: RLS on, public access revoked. A test now fails if any table in `knock` is missing RLS.

### 3. Functions callable by anyone; views bypassing RLS (High)

Postgres lets every role run every function by default. The ledger functions (post entries,
confirm payments, reserve withdrawals) take the user id as an argument, so anyone able to
call them could act as anyone. Views also ran with their owner's rights, which skips RLS.
Today the `knock` schema is not exposed to the Data API, so this was not reachable, but one
settings change would have opened it.

Fixed: execute on all `knock` functions revoked from PUBLIC, `anon` and `authenticated`
(and for future functions); all table, sequence and schema access revoked from `anon` and
`authenticated`; views set to `security_invoker`. Tests check both.

### 4. Customer could choose who pays the provider fee (Medium)

The withdrawal request passed the customer's `fee_bearer` straight into the record. Sending
`fee_bearer: "business"` made Knock absorb Breet's fee whenever Breet's webhook did not say
otherwise. Fixed: the API only accepts the fields a customer may choose, and the database
clears `fee_bearer` on insert; it is set from Breet's own report.

### 5. No per-customer rate limit on the crypto API (Medium)

Breet allows 5 new wallet addresses per minute for the whole integration. One account could
use that up and block address generation for every customer. Fixed: 60 requests and 10
writes per customer per minute, on top of the shared Breet gate.

### 6. Dashboard security headers (Medium)

The Vercel config set only `nosniff` and a referrer policy. The hosted payment page and the
dashboards could be framed by another site (clickjacking), and there was no CSP or HSTS.
Fixed in `dashboard/vercel.json`: Content-Security-Policy (no inline scripts, no framing,
only Google Fonts as an outside source), `X-Frame-Options: DENY`, HSTS,
`Permissions-Policy` and `Cross-Origin-Opener-Policy`. Checked in a browser: Knock Business,
the payment page and Knock Admin all load with no CSP errors.

### 7. Knock Admin shares a site with Knock Business (Medium, needs you)

`admin.html` is built and deployed together with the business dashboard, so anyone with the
business URL can load the admin app. Every admin action is still checked on the server
(staff role plus two-factor sign-in, `aal2`), so this is exposure, not a hole. Before real
data: deploy Knock Admin as its own Vercel project on its own domain, behind Vercel
password/SSO protection or an IP allow list. This keeps admin fully separate, as agreed.

### 8. Android signing key in the repo (Medium)

`android/app/prototype.jks` and its password are committed on purpose so every CI build
installs over the last one. Anyone can sign an APK with it, so it must never be used for a
store release. Release builds now use an upload key from CI secrets when
`KNOCK_UPLOAD_KEYSTORE` and its three companions are set, and fall back to the prototype key
otherwise. For the Play Store: create an upload key, store it in GitHub secrets, and use a
new application id (not `com.knockapp.prototype`).

### 9 to 12. Smaller fixes

- **SSRF guard** (`backend/src/business/webhooks-out.ts`): business webhook URLs are resolved and private addresses refused. IPv4-compatible, NAT64, 6to4, Teredo, documentation and site-local IPv6 forms are now refused too.
- **Rate limiter memory** (`backend/src/ratelimit.ts`): expired entries are now cleared, so many different IPs cannot grow memory without limit.
- **Vite** upgraded 6.0.7 → 6.4.6 (dev server could be read by other websites). `npm audit`: 0 issues in both packages.
- **`.gitignore`**: `.env`, keystores, `key.properties` and Firebase/Google service files are now excluded everywhere.

### 13. Supabase JWT signing (Low, recommendation)

The backend checks Supabase access tokens with the legacy shared JWT secret (HS256). It
checks signature, expiry and role correctly. Before launch, move the project to Supabase's
asymmetric JWT signing keys and verify with the public key set, so the backend never holds a
secret that could mint tokens.

### 14. The in-app sandbox (Info)

`lib/sandbox/` is a demo server that runs inside the app. Its password hashing (PBKDF2,
1,500 rounds) and fixed "vault" key are fine for a demo and clearly labelled, but none of it
should be reused as a real backend. Real sign-in is Supabase Auth.

## Checked and fine

- **Secrets and git history:** all branches scanned for API keys, JWTs, private keys and passwords. Only test fixtures and the deliberate prototype keystore were found. Breet keys come from the environment only, sandbox and production use different variable names, and production refuses to start without explicit confirmation.
- **Webhooks in:** Breet webhooks need the shared secret and a Breet IP, and money only moves after Knock re-checks the transaction with Breet's API. Paystack signatures use constant-time comparison. Events are stored once by id.
- **Access control:** every business and admin action is checked in the database in the same transaction as the work (role permissions, owner overrides, maker-checker on payouts, a second approver for large payouts, dual approval for staff actions, MFA required for all admin actions).
- **Input and SQL:** the dashboards can only call a fixed list of operations with bound parameters; no SQL is built from user input. Errors never return SQL or stack traces.
- **XSS:** React escapes all output; the only raw HTML is the generated QR code.
- **CORS:** exact-match allow list; bearer tokens only, no cookies, so no CSRF.
- **Customer app:** no admin screens; developer tools only in debug builds; session token in Keychain / Keystore; Android backups off; no cleartext HTTP.
- **Withdrawals:** refused until the transaction-PIN/biometric check service exists (`verifyTransactionAuth` returns false). Keep it that way until it is built.

## When you deploy

1. In Supabase API settings, do **not** add `knock` to the exposed schemas.
2. `DATABASE_URL` for the backend must be the `postgres` (schema owner) connection.
3. Turn on two-factor sign-in for every staff account.
4. Set `DASHBOARD_ORIGINS` to the exact dashboard URLs and `TRUSTED_PROXIES` to your load balancer.

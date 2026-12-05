# Knock web app

The Knock customer app as a mobile-first web app (installable PWA). It replaces
the need to install the Flutter app: open the link on a phone, then "Add to
Home screen" to get a full-screen app with the Knock icon.

**Sandbox only.** Accounts, balances and transactions live in the browser's
localStorage (`src/lib/store.ts`). No real money moves and nothing reaches
9PSB, Daya or a bill aggregator yet.

## Routes

- `/` public website (hero, how it works, features, security, FAQ, footer). Sign up / Log in go to the app.
- `/app` the app (`/app?start=signup` or `?start=login` opens that form). The installed PWA starts here.

## Flows

- Welcome, sign up, log in, 4-digit transaction PIN
- Home: one balance at a time (Naira / Dollars switch), Add money / Withdraw,
  permanent 9PSB account number, KYC prompt, quick actions, recent activity
- Tabs: Home, Dollars, Trade, History, Me (left sidebar on desktop). Knock is not
  chat-based; the old "Ask Knock" assistant is removed.
- Dollars (Daya in production, see `docs/DAYA_INTEGRATION.md` on PR #8):
  - dollar balance held as USDT/USDC
  - instant buy (from Naira) and sell, with a locked-rate quote and a 30 s countdown;
    an expired rate must be refreshed before the PIN step
  - buy by bank transfer: temporary NGN account, Daya's exact response amount
    (includes the collection charge), shown only while the window is open
  - receive USDT/USDC on a permanent address, optionally converted to Naira on arrival
  - USD and EUR receiving accounts for Tier 2 customers
  - cash out to a bank (Tier 2)
  - deposits move Received, Processing, then Completed / On review / Failed, and
    are credited only on Completed. The sandbox lets you pick the outcome.
  - Open decisions: how sell proceeds reach Naira (`SELL_PAYOUT` in store.ts) and
    Knock's fee source (quote `fee`, currently 0)
- Deposit (9PSB account, sandbox transfer), Withdraw (Tier 2 only)
- Airtime, data, electricity, cable TV, betting
- History with filters, receipts, notifications, KYC (BVN + NIN to Tier 2), profile

No admin or staff screens live here (admin is the separate Knock Admin app).

## Run

```bash
cd webapp
npm install
npm run dev      # http://localhost:5173
npm run build    # type-checks and builds to dist/
```

## Deploy

Vercel project with root directory `webapp` (config in `vercel.json`).

## Next: real backend

Swap the functions in `src/lib/store.ts` for calls to the Supabase backend in
`backend/` (same operation names). The dollar functions list the PR #8 endpoint each one maps to.

## Security features (2026-12-05)
Me > Security: two-step login (authenticator app, Supabase MFA), Face ID / fingerprint (Supabase
passkeys, shown once enabled in the dashboard), signed-in devices and login history, saved
withdrawal addresses with a 24 hour wait and a "saved only" switch, account freeze (also from the
login screen), PIN lock after 5 wrong tries. Every withdrawal has a review step, then the PIN.
Risky withdrawals are held by rules in the database (`knock_private.risk_assess`); the customer can
cancel a hold, staff release it with `knock_private.staff_release_hold`. Receipts show the
transaction ID and, for crypto, network, hash and confirmations, and can be downloaded.
SQL: `supabase/migrations/20261205140000_knock_security.sql`; pending step in
`docs/security/knock-security-last-step.sql`. Later stage: `docs/security/PROOF_OF_RESERVES.md`.

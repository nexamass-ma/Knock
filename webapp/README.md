# Knock web app

The Knock customer app as a mobile-first web app (installable PWA). It replaces
the need to install the Flutter app: open the link on a phone, then "Add to
Home screen" to get a full-screen app with the Knock icon.

**Sandbox only.** Accounts, balances and transactions live in the browser's
localStorage (`src/lib/store.ts`). No real money moves and nothing reaches
9PSB, Breet or a bill aggregator yet.

## Routes

- `/` public website (hero, how it works, features, security, Knock Business, FAQ, footer). Sign up / Log in go to the app.
- `/app` the app (`/app?start=signup` or `?start=login` opens that form). The installed PWA starts here.

## Flows (same as the Flutter app)

- Welcome slides, sign up, log in, 4-digit transaction PIN
- Home: one Naira balance (no crypto rates, no chart), Deposit / Withdraw / Crypto,
  9PSB account strip, promo slides, KYC prompt, quick actions, recent activity
- Knock AI chat (floating button): understands requests like "Buy ₦1,000 MTN
  airtime" or "Buy ₦20,000 of USDT", prices them with the same quote
  functions as the screens, and nothing moves until the customer approves with
  their PIN. Intent matching is rule-based in the browser for now.
- Deposit (9PSB virtual account, sandbox transfer), Withdraw (Tier 2 only)
- Sell gift card (photo or e-code, reviewed then paid), send a gift card
- Buy crypto, sell crypto (from wallet or via deposit address), rates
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
`backend/` (same operation names), and `parse()` in
`src/screens/Assistant.tsx` for the backend assistant endpoint.

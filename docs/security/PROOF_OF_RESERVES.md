# Proof of reserves and independent audits (later stage)

Status: recommendation only. Nothing here is built yet. Revisit when real customer money is
held (after Daya and 9PSB go live) and again before total balances pass roughly $1M.

## Why
Customers hold Naira and dollar (USDT/USDC) balances with Knock. Proof of reserves lets anyone
check that Knock holds at least as much as it owes customers, without trusting a screenshot.

## What a good version looks like
1. **Liabilities: a Merkle tree of customer balances.** At a set time (say monthly), take every
   customer's balance, hash each one with a private per-customer salt, and publish the Merkle root.
   Each customer can open "Verify my balance" in the app and check that their own leaf is in the
   tree. No one else's balance is revealed.
2. **Assets: proof Knock controls the funds.**
   - Stablecoins held directly: sign a message with each wallet address, or move a small set
     amount on-chain, and publish the addresses so anyone can read the balances.
   - Stablecoins held at Daya (custodial): a signed balance attestation from Daya for the same
     timestamp.
   - Naira at 9PSB: a bank balance confirmation letter for the same date.
3. **Reserve ratio:** assets / liabilities, published with the date and the Merkle root. It must
   be 100% or more, per currency.
4. **Independent attestation.** An outside accounting firm checks steps 1 to 3 and signs a report.
   Publish each report on the website (a /reserves page) with the date.

Limits to state honestly: a snapshot does not prove there were no loans against the assets, and it
says nothing about what happens between snapshots. An attestation from an auditor covers this better
than a self-published tree alone.

## Independent security audits
- **Before launch with real money:** an external penetration test of the web app, the Supabase
  project (RLS, functions, auth settings) and the backend, plus a code review of the money paths.
- **Yearly** after that, and after any big change to how money moves.
- **Ongoing:** a responsible-disclosure page (security@ address) and, later, a bug bounty.
- **Compliance:** in Nigeria, CBN and SEC rules for virtual asset service providers can require
  audited financials and information security standards (e.g. ISO 27001 or PCI DSS if cards come).
  Check current requirements with a lawyer before launch; they change.

## Known gaps an auditor will flag today (2026-12-05)
- The app still writes the wallet balance itself (sandbox design). A database guard checks new
  withdrawals, freeze, 2FA and session state, but real money movement must move to server
  functions (backend PR #8) before going live.
- New-device and security emails need an email provider key (Resend) in Supabase Vault.
- Passkeys need to be switched on in Supabase (Authentication > Passkeys).

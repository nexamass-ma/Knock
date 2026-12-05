# Knock Admin

Staff operations dashboard for Knock. A separate app from the customer web app (`webapp/`):
own Vercel project, own sign-in session (tab only), never linked from the customer app.

- Stack: Vite + React 18 + TypeScript, same design language as `webapp/`.
- Data: only the `public.admin_*` database functions (see `supabase/migrations/`). Each one
  refuses anyone who is not active staff, has not passed 2-step sign-in (aal2) or lacks the role.
- Every staff action (and every customer profile opened) is written to `knock_private.audit_log`.
- Balance adjustments need two people (requester and a different admin/owner approver).
- Staff freeze locks the account: the customer cannot unfreeze it.
- Signs out after 15 minutes idle. "Preview with sample data" runs everything on fake data in the tab.

Roles: owner (everything incl. staff), admin, compliance, finance, support, viewer.

Last database step (needs the SQL editor): `docs/admin/knock-admin-monday.sql`.

```
npm ci && npm run dev
```

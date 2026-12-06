# Accounts backend

The sign-up / sign-in system for paying customers (later) lives in [`accounts/`](../accounts/): a
separate TypeScript service (Hono) with its own database, running on Cloudflare Workers + D1 in
production and on Node.js + SQLite locally. It is not part of the public site build and is not
deployed yet.

- API: `/api/account/*` (signup, login, logout, me, password forgot/reset/change, email verify/resend)
- Run locally with the pages on the same origin: `cd accounts && npm ci && npm run dev` → http://localhost:4900
- Everything else (security design, schema, environment variables, deploy steps): [`accounts/README.md`](../accounts/README.md)

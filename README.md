# BarberOS — Barber SaaS starter

A polished, responsive barbershop operations dashboard with demo queue interactions, a loyalty-card experience, billing placeholders, and a Supabase SQL schema.

## What's included

- Dashboard overview with revenue, client, wait-time and loyalty metrics
- Demo queue filters, search and status progression (waiting → in chair → done)
- Loyalty program page and digital stamp card component
- Workspace settings and Stripe/Supabase connection placeholders
- `supabase/schema.sql` with multi-tenant tables, tenant-aware foreign keys, RLS, shop bootstrap function and idempotent visit stamp awarding function

## Supabase setup

The dashboard uses Supabase for shop data. Customer QR enrollment and private loyalty-card lookup require the additional SQL migration below. Stripe remains a placeholder.

## Run locally

Requirements: Node.js 20.9+ and npm.

```bash
npm install
npm run dev
```

Open http://localhost:3000.

1. In Supabase **SQL Editor**, run `supabase/migrations/2026-12-08_customer_qr_portal.sql` after the existing schema.
2. Keep `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the project-root `.env.local`.
3. Add `SUPABASE_SECRET_KEY` to `.env.local` for the server enrollment endpoint. Older projects can use `SUPABASE_SERVICE_ROLE_KEY`. Never prefix either with `NEXT_PUBLIC_` or expose the key in browser code.
4. Restart the Next.js server after changing environment variables.

The shop QR rotates its signed URL every 60 seconds; each displayed, copied, or downloaded URL expires after 90 seconds. Scanning creates a 15-minute form session. Enrollment requires a name and a phone or email, allows one normalized phone/email and one network IP hash per shop, and returns a separate personal card link at `/card/{token}`. Anyone with that personal link can view the card; there is no email or phone recovery yet. Public database functions return only the selected shop's queue counts and card fields, and direct anonymous table access remains disabled.

Use `.env.example` as the variable-name reference. The live `.env.local` should never be committed.

## Stripe later

The settings screen is a placeholder only. When adding Stripe:
- derive shop identity from the authenticated server session, never from browser-supplied `shopId`;
- verify Stripe webhook signatures against the raw request body;
- make webhook handling idempotent;
- persist subscription lifecycle state from verified Stripe events;
- enforce access on the server, not only in the UI;
- decide German/EU VAT treatment with an accountant or tax professional before presenting a price as VAT-inclusive.

## Skills in your local coding environment

The repositories you supplied are agent-specific skills, not dependencies of this Next.js app. Install them in the coding agent you actually use. The project includes `AGENTS.md` with the build brief and design constraints.

### Codex + Ponytail

Ponytail's repository documents this Codex install flow:

```bash
codex plugin marketplace add DietrichGebert/ponytail
codex plugin add ponytail@ponytail
```

Then open `/hooks` in Codex, trust its lifecycle hooks, and start a new thread.

### Add the design skills

The other repositories have their own installation instructions and may support different agents/CLIs. Clone each repository and follow its current README; don't assume a Claude Code slash command works in Codex.

- https://github.com/pbakaus/impeccable
- https://github.com/Nutlope/hallmark
- https://github.com/heydamir/unslop
- https://github.com/EL4CTEO/fast-anything

Ponytail and Fast Anything are coding-agent workflows. Fast Anything focuses on profiling and optimizing measured hot paths; it is not a reason to prematurely rewrite this small UI. Impeccable, Hallmark and Unslop guide design critique and anti-generic UI review.

## Before a real pilot

- Add authentication and shop onboarding.
- Add server-side role checks and test RLS using separate shop accounts.
- Implement queue mutations as validated server actions/RPCs.
- Implement public loyalty card pages using unguessable tokens and minimal returned fields.
- Add idempotent reward redemption with a server-side transaction.
- Add GDPR privacy notice, retention/deletion workflow, processor agreements and lawful marketing-consent handling.
- Add tests for tenant isolation, duplicate webhook delivery and loyalty stamp idempotency.

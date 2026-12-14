# BarberOS project instructions

## Product direction
Build a calm, editorial operations tool for independent barbershops. It should feel like a considered piece of shop equipment: precise, warm, confident, not a generic admin template.

## Coding approach
- Read existing code before adding abstractions. Prefer the smallest complete implementation.
- Do not add dependencies when browser/platform APIs or existing components are enough.
- Keep business logic out of client components where it affects authorization, money, customer data or loyalty rewards.
- Validate all untrusted inputs at trust boundaries.
- Never expose service-role keys or Stripe secrets to the browser.
- Every tenant query must be scoped by shop and protected by RLS/server authorization.
- Add tests for branches involving money, security, state transitions or idempotency.
- In multi-step create flows, preserve successfully created records when a later step fails; explain what succeeded and make retries safe instead of deleting prior work.
- Report what was tested and what remains unverified.

## Visual direction
- Warm off-white canvas, charcoal sidebar, restrained acid-lime accent, muted sage status colors.
- Strong typography hierarchy; DM Sans / Manrope / DM Mono are the current system.
- Avoid generic gradients, oversized rounded cards, decorative blobs, emoji icons, and unnecessary charts.
- Keep the dashboard dense enough for a working barbershop but readable at a glance.
- Preserve responsive layouts and keyboard-accessible controls.

## Scope constraints
- Supabase is intentionally not connected yet.
- Demo data must be labelled as demo data.
- Never imply a client-side mock action persisted to a database.
- Stripe is a placeholder until authentication and shop ownership exist.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

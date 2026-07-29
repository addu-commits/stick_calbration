# Stick Calibration

A browser-based DualShock/DualSense/PSVR2 stick drift calibration tool, using
WebHID — no native app or driver install required.

The calibration protocol itself is ported from the MIT-licensed
[dualshock-tools](https://github.com/dualshock-tools/dualshock-tools.github.io)
project; see `packages/hid-protocol/NOTICE.md` for what was changed.

## Layout

- `packages/hid-protocol/` — the ported HID calibration protocol, as a
  standalone package.
- `apps/web/` — an early Next.js scaffold, superseded before it was built out
  (see `deployed/` for what's actually live). Kept for reference.
- `supabase/schema.sql` — the Postgres schema (controllers, calibrations,
  subscriptions, RLS policies) for the account/history dashboard.
- `deployed/` — a snapshot of the code that's actually live in production.
  The real site runs as part of a larger Astro + Express app, not as a
  standalone deploy of this repo:
  - `deployed/frontend/src/pages/labs/stickcalibration/` — the landing page,
    calibration wizard, and account dashboard (Astro pages).
  - `deployed/frontend/src/lib/hid-protocol/` — the copy of the protocol
    package the live site imports directly.
  - `deployed/server/stripe-billing.js` — Stripe Checkout + webhook handling,
    mounted into the production Express server.

## Live site

https://www.truenorthlink.com/labs/stickcalibration/

Calibration works with no account. Signing in (magic link via Supabase) adds
saved history and multi-controller tracking. Plus/Pro tiers are billed via
Stripe (test mode while in beta).

## License

The ported protocol code under `packages/hid-protocol/` carries the original
MIT license — see `packages/hid-protocol/LICENSE-DUALSHOCK-TOOLS.txt`.

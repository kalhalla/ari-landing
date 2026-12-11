# ari-landing

The Learn with Ari website (learnwithari.co.uk). Pushing to `main` deploys it through Cloudflare Workers Builds.

## Ari Tutor (private test)

- `worker/engine.js`: five skills (fractions, percentages, decimals, long multiplication, ratio). Questions, marking, mistake detection, hint ladder and mastery. No AI.
- `worker/index.js`: the `/api/tutor/*` API. Calls Claude only to re-word a ready-made hint, then checks the result.
- `tutor.html`, `report.html`: the child's lesson and the parent report.
- `voices.html`: private voice comparison (browser voice against paid voices on Workers AI, and Whisper for listening).
- `schema.sql`: the D1 tables (database `ari-tutor`).
- `worker/accounts.js`: parent accounts (email and password) and the Stripe webhook that switches access on and off.
- `account.html`: sign up, sign in, start the free month, manage the subscription.
- `tests/`: run with `node --test tests/engine.test.mjs`.

Secrets live on the Worker, not in this repo:

- `PREVIEW_KEY`: the test password. Open `/tutor.html?key=<PREVIEW_KEY>` once per device. With no key set, the API refuses everything.
- `STRIPE_WEBHOOK_SECRET`: the signing secret of the Stripe webhook that posts to `/api/stripe/webhook`.
- `ANTHROPIC_API_KEY`: optional. Without it, every hint is the ready-made one.

The hints and worked examples have not yet been reviewed by a teacher. Do not open the tutor to children until that review, a safeguarding review and a data-protection review are done.

Public sign-up is off while `SIGNUPS_OPEN` is "0" in `wrangler.jsonc`. To test locally: `wrangler dev -c wrangler.local.jsonc` (a copy of the config without the AI binding).

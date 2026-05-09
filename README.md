# Gatelet

Phase 1 scaffold for Gatelet, a Cloudflare-hosted service that gates links behind CAPTCHA, a password, or both, then either reveals them or redirects immediately on success.

## Stack

- React 19 + TypeScript + Vite for the client app
- Cloudflare Pages Functions for edge APIs
- Wrangler for local Pages preview and deployment
- D1 migrations for the gate, link, and access-event schema

## Commands

```bash
npm install
npm run dev
npm run dev:client
npm run build
npm run test:unit
npm run db:migrate:local
npm run preview
npm run preview:cf
npm run smoke:prodlike
npm run deploy:cf
npm run lint
```

## Current Project Shape

- `src/` contains the builder, public gate shell, and the static support/legal pages.
- `functions/` contains Cloudflare Pages Functions such as `/api/health`.
- `migrations/` contains the starting D1 schema for gates, gate links, and access events.
- `workers/email-service/` contains the dedicated Cloudflare Worker used for outbound email sending through Cloudflare Email Service.
- `public/_redirects` keeps slug routes on the SPA while preserving API routes.
- `wrangler.jsonc` is the Cloudflare Pages source of truth for local and deployed configuration.

## CI

- GitHub Actions runs `npm run lint`, `npm run test:unit`, and `npm run build` on every push and pull request.
- Production deploys are expected to come from Cloudflare Pages' native GitHub integration instead of GitHub Actions direct uploads.
- Link the repository to an existing Pages project in Cloudflare, point the production branch at `main`, and set the Pages build command to `npm run build` with build output directory `dist`.
- Production env vars and the real D1 binding still need to be configured in Cloudflare Pages.
- Remote D1 migrations are not run by this repo's CI workflow; apply them separately with `npx wrangler d1 migrations apply GATELET_DB --remote` when schema changes are ready for production.

## Runtime Notes

- The gate APIs expect a D1 binding named `GATELET_DB`.
- Local Pages development is prewired to a persisted local D1 database named `gatelet-local`.
- Replace the synthetic D1 `database_id` in `wrangler.jsonc` with a real D1 database before deploying.
- Outbound email runs through the separate `gatelet-email-service` Worker, which the Pages app reaches through the `EMAIL_SERVICE` service binding.
- Failed unlocks only redirect to Gatelet's built-in `/denied` page after 3 consecutive failed verifications for the same gate and requester.
- CAPTCHA gates require both `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`.
- Password-only gates work once D1 is bound.
- The create-gate page and CAPTCHA-based public gates now render Turnstile when both keys are available.
- Gates can either reveal stored links or redirect immediately after a successful pass.
- Immediate redirect currently requires exactly one destination URL.
- Gates now support configurable retention windows plus a permanent option.
- Expired gates are purged during gate-related traffic, and any gate with more than 90 days of inactivity is also deleted.
- Selecting a permanent path in the builder shows a support CTA because those routes skip fixed expiry and can stay live until they hit the 90-day inactivity cutoff.
- The support page can embed Stripe Checkout directly when `STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY`, and at least one of `STRIPE_SUPPORT_ONE_TIME_PRICE_ID` or `STRIPE_SUPPORT_RECURRING_PRICE_ID` are configured.
- The support page can also show a live rolling 12-month balance meter from linked paid Stripe support transactions when `GATELET_SUPPORT_MONTHLY_COST_CENTS` is configured.
- The `/denied` page can render Google AdSense display slots from `GATELET_ADSENSE_CLIENT_ID`, `GATELET_ADSENSE_DENIED_PRIMARY_SLOT`, and `GATELET_ADSENSE_DENIED_SECONDARY_SLOT`.
- `POST /api/gates/admin` creates true permanent gates when the request includes `Authorization: Bearer <GATELET_ADMIN_API_KEY>` or `x-gatelet-admin-key: <GATELET_ADMIN_API_KEY>`.
- Basic abuse controls are enabled in D1 with env-configurable defaults.
- `GATELET_CREATE_RATE_LIMIT_MAX` defaults to `5` successful creates per client.
- `GATELET_CREATE_RATE_LIMIT_WINDOW_MINUTES` defaults to `60`.
- `GATELET_FAILED_UNLOCK_RATE_LIMIT_MAX` defaults to `8` failed attempts per gate per client.
- `GATELET_FAILED_UNLOCK_RATE_LIMIT_WINDOW_MINUTES` defaults to `15`.
- Set either `*_MAX` value to `0` to disable that limit.

## Email Service

Gatelet now expects Cloudflare Email Service for outbound email.

1. Onboard `gatelet.app` in Cloudflare Email Sending so Cloudflare provisions the `cf-bounce` DNS records, SPF, DKIM, and DMARC for the domain.
2. Deploy the email Worker once with `npm run deploy:email`.
3. Keep the Pages project bound to that Worker through `EMAIL_SERVICE` in `wrangler.jsonc`.
4. Use `POST /api/email/test` with the admin API key to verify delivery end-to-end.

Example admin-only test call:

```bash
curl -X POST https://gatelet.app/api/email/test \
	-H "Authorization: Bearer $GATELET_ADMIN_API_KEY" \
	-H "Content-Type: application/json" \
	-d '{
		"to": "you@example.com",
		"subject": "Gatelet email delivery test",
		"message": "If you received this, outbound mail is configured correctly."
	}'
```

The email Worker is intentionally not exposed on a public route. Pages Functions reach it only through a service binding, so the public app does not become an open mail relay.

## Local Phase 1 Flow

Use `npm run dev` for normal full-stack local development. It starts the Vite client and the Cloudflare Pages runtime together, with the app available on `http://127.0.0.1:5173`.

```bash
npm install
npm run db:migrate:local
npm run dev
```

That gives you:

- the SPA frontend from the Vite dev server on `127.0.0.1:5173`
- Pages Functions under `/api/*`, proxied from Vite to the local Pages runtime on `127.0.0.1:8788`
- a persisted local D1 database backing `GATELET_DB`
- builder controls for path retention, with gates expiring after the selected window

If you only need the frontend dev server, use `npm run dev:client`.

Use `npm run preview:cf` when you want a production-like check against built assets from `dist/`.

If you want to test CAPTCHA modes locally, add a `.dev.vars` file beside `wrangler.jsonc`:

```dotenv
TURNSTILE_SITE_KEY=1x00000000000000000000AA
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
```

Those are Cloudflare's documented test keys for localhost and local Pages development.

With those keys configured, the create-gate page also requires Turnstile before submission.

Optional Google AdSense config for the built-in `/denied` page:

```dotenv
GATELET_ADSENSE_CLIENT_ID=ca-pub-1234567890123456
GATELET_ADSENSE_DENIED_PRIMARY_SLOT=1234567890
GATELET_ADSENSE_DENIED_SECONDARY_SLOT=2345678901
```

Use standard AdSense display units here. The denied page labels them as advertisements and keeps normal navigation separate from the ad area.

Optional embedded Stripe support checkout in `.dev.vars`:

```dotenv
STRIPE_PUBLISHABLE_KEY=pk_test_replace_me
STRIPE_SECRET_KEY=sk_test_replace_me
STRIPE_SUPPORT_ONE_TIME_PRICE_ID=price_replace_me
STRIPE_SUPPORT_RECURRING_PRICE_ID=price_replace_me
GATELET_SUPPORT_MONTHLY_COST_CENTS=7900
GATELET_SUPPORT_CURRENCY=eur
```

The support page will mount Stripe Checkout directly inside Gatelet when the key pair and at least one Price ID are present. This integration keeps checkout on the support page and disables redirect-based payment methods.

If `GATELET_SUPPORT_MONTHLY_COST_CENTS` is set, the support page also shows a live rolling 12-month balance meter. One-time support is counted from paid support checkout sessions in the last 12 months, recurring support is counted from linked paid invoices for `STRIPE_SUPPORT_RECURRING_PRICE_ID` in the same window, and the combined total is compared against 12 times your configured monthly cost target. When the balance goes above zero, the UI shows the surplus, a goose line, and the number of years currently funded at the present monthly cost. `STRIPE_SUPPORT_MONTHLY_PRICE_ID` is still accepted as a backward-compatible fallback for the recurring price ID. `GATELET_SUPPORT_CURRENCY` defaults to `eur`; keep it aligned with the Stripe Prices you use for support.

Optional admin-only permanent gate creation key in `.dev.vars`:

```dotenv
GATELET_ADMIN_API_KEY=replace-with-a-long-random-secret
```

With that configured, you can create a true permanent gate without using the UI:

```bash
npm run gate:create:permanent -- --slug evergreen --password replace-me --link https://example.com/forever
```

Useful variants:

```bash
npm run gate:create:permanent -- --slug whatsapp --pass-action redirect --password replace-me --link https://chat.whatsapp.com/example
npm run gate:create:permanent -- --base-url https://gatelet.app --slug docs --password replace-me --link https://example.com/a --link https://example.com/b
```

The script reads `GATELET_ADMIN_API_KEY` from your environment and defaults to `http://127.0.0.1:8788` unless you pass `--base-url` or set `GATELET_ADMIN_BASE_URL`.

Admin-created gates bypass the normal 90-day inactivity cleanup and always store `expiresAt` as `null`.

Optional abuse-control overrides in `.dev.vars`:

```dotenv
GATELET_CREATE_RATE_LIMIT_MAX=5
GATELET_CREATE_RATE_LIMIT_WINDOW_MINUTES=60
GATELET_FAILED_UNLOCK_RATE_LIMIT_MAX=8
GATELET_FAILED_UNLOCK_RATE_LIMIT_WINDOW_MINUTES=15
```

You can start from `.dev.vars.example` and copy the values you actually want in `.dev.vars`.

If you are rerunning the local smoke flow repeatedly, temporarily set `GATELET_CREATE_RATE_LIMIT_MAX=0` and `GATELET_FAILED_UNLOCK_RATE_LIMIT_MAX=0` in `.dev.vars` so the smoke client does not trip the abuse limits during iterative testing.

## Production-Like Smoke Checks

The fastest production-like lane in this repo is built assets plus Pages Functions via `npm run preview:cf`. The same smoke runner can also hit a Cloudflare Pages preview deployment later by changing the base URL.

Fastest single-command local smoke run:

```bash
npm run smoke:prodlike:local
```

That command applies local migrations, clears old smoke-only D1 rows, starts the built Pages preview, runs the smoke suite against `http://127.0.0.1:8788`, and shuts the preview server back down.

Automated smoke run against local built preview:

```bash
npm run db:migrate:local
npm run smoke:prodlike:reset-local
npm run preview:cf
```

In a second terminal:

```powershell
$env:GATELET_SMOKE_BASE_URL='http://127.0.0.1:8788'
npm run smoke:prodlike
```

The runner asserts that the first two consecutive failed unlock attempts stay on the gate, the third returns the built-in `/denied` URL, and a successful unlock resets the streak.

If you prefer direct flags instead of environment variables, run `node scripts/smoke-production-like.mjs --base-url <url>`.

When create-page Turnstile is enabled, the smoke runner submits Cloudflare's documented dummy token `XXXX.DUMMY.TOKEN.XXXX` by default. That works with the Turnstile test keys above. If you need to override it, set `GATELET_SMOKE_CREATE_CAPTCHA_TOKEN` or pass `--create-captcha-token`.

What the automated smoke runner verifies:

- a unique slug reports as available before create
- a password reveal gate can be created and fetched back via public metadata
- the same slug is rejected on duplicate create
- the first two wrong passwords stay on the gate without a redirect
- the third consecutive wrong password returns the built-in `/denied` redirect URL
- a correct password reveals the stored links and resets the failure streak
- a redirect gate returns `redirectUrl` on successful unlock

Manual browser checklist before deploy:

1. Create a reveal gate in the UI with a unique slug and two destination links.
2. Open the returned public URL in a fresh tab and confirm the challenge UI matches the chosen gate mode.
3. Submit an incorrect password twice and confirm the gate stays in place with an error message.
4. Submit the wrong password a third consecutive time and confirm the browser lands on Gatelet's built-in `/denied` page.
5. Retry with the correct password and confirm the reveal gate shows the stored links in order.
6. Submit one more wrong password and confirm the gate stays in place again, showing the failure streak reset.
7. Create a second gate with immediate redirect enabled and one destination link, then confirm successful unlock navigates straight to that target.
8. Return to the builder, reuse the first slug, and confirm the availability message and create request both reject it.

When you have a non-production Cloudflare preview deployment, rerun the same smoke command against that preview URL instead of localhost.

## Phase 1 Focus

- Anonymous gate creation
- Public slug routes on the main domain
- CAPTCHA, password, or combined gating
- Link reveals or immediate redirect on pass
- Failure redirect path for abusive or failed access attempts

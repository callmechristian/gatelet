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
npm run db:migrate:local
npm run preview
npm run preview:cf
npm run deploy:cf
npm run lint
```

## Current Project Shape

- `src/` contains the one-page Phase 1 app shell and the public route shell.
- `functions/` contains Cloudflare Pages Functions such as `/api/health`.
- `migrations/` contains the starting D1 schema for gates, gate links, and access events.
- `public/_redirects` keeps slug routes on the SPA while preserving API routes.
- `wrangler.jsonc` is the Cloudflare Pages source of truth for local and deployed configuration.

## Runtime Notes

- The gate APIs expect a D1 binding named `GATELET_DB`.
- Local Pages development is prewired to a persisted local D1 database named `gatelet-local`.
- Replace the synthetic D1 `database_id` in `wrangler.jsonc` with a real D1 database before deploying.
- Failed challenge attempts redirect to `FAILURE_REDIRECT_URL` when configured, otherwise they fall back to `/denied`.
- CAPTCHA gates require both `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`.
- Password-only gates work once D1 is bound.
- CAPTCHA and combined modes now render Turnstile on the public gate page when both keys are available.
- Gates can either reveal stored links or redirect immediately after a successful pass.
- Immediate redirect currently requires exactly one destination URL.
- Basic abuse controls are enabled in D1 with env-configurable defaults.
- `GATELET_CREATE_RATE_LIMIT_MAX` defaults to `5` successful creates per client.
- `GATELET_CREATE_RATE_LIMIT_WINDOW_MINUTES` defaults to `60`.
- `GATELET_FAILED_UNLOCK_RATE_LIMIT_MAX` defaults to `8` failed attempts per gate per client.
- `GATELET_FAILED_UNLOCK_RATE_LIMIT_WINDOW_MINUTES` defaults to `15`.
- Set either `*_MAX` value to `0` to disable that limit.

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

If you only need the frontend dev server, use `npm run dev:client`.

Use `npm run preview:cf` when you want a production-like check against built assets from `dist/`.

If you want to test CAPTCHA modes locally, add a `.dev.vars` file beside `wrangler.jsonc`:

```dotenv
TURNSTILE_SITE_KEY=1x00000000000000000000AA
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
```

Those are Cloudflare's documented test keys for localhost and local Pages development.

You can also add `FAILURE_REDIRECT_URL` to `.dev.vars` to send failed unlock attempts to an external ad page instead of the built-in fallback route.

Optional abuse-control overrides in `.dev.vars`:

```dotenv
GATELET_CREATE_RATE_LIMIT_MAX=5
GATELET_CREATE_RATE_LIMIT_WINDOW_MINUTES=60
GATELET_FAILED_UNLOCK_RATE_LIMIT_MAX=8
GATELET_FAILED_UNLOCK_RATE_LIMIT_WINDOW_MINUTES=15
```

## Phase 1 Focus

- Anonymous gate creation
- Public slug routes on the main domain
- CAPTCHA, password, or combined gating
- Link reveals or immediate redirect on pass
- Failure redirect path for abusive or failed access attempts

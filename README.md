# Gatelet

Gatelet is a deployed Cloudflare-hosted link gate. It lets anyone create a public slug that protects one or more destination links behind CAPTCHA, a password, or both.

## Current Product

- Anonymous gate creation with custom or random slugs
- Public gate routes on the main domain
- CAPTCHA, password, or combined verification
- Reveal links after success, with immediate redirects reserved for admin-created gates
- Configurable retention windows plus admin-only permanent gates
- Failed-attempt handling with rate limits and the built-in `/denied` page
- Privacy, terms, abuse/contact, and support pages
- Optional Stripe-backed support checkout and optional AdSense slots on `/denied`

This is not an account system, a secure vault, or a content-hosting platform. It is a small product for putting friction in front of links and making bots work harder.

## Stack

- React 19 + TypeScript + Vite
- Cloudflare Pages Functions
- Cloudflare D1
- Cloudflare Turnstile
- Wrangler

## Commands

```bash
npm install
npm run dev
npm run build
npm run test:unit
npm run lint
npm run preview:cf
npm run smoke:prodlike:local
npm run gate:create:permanent -- --slug evergreen --password replace-me --link https://example.com
npm run gate:seed:local-dev
```

## Local Dev

```bash
npm install
npm run db:migrate:local
npm run dev
npm run gate:seed:local-dev
```

- Vite app: `http://127.0.0.1:5173`
- Local Pages runtime: `http://127.0.0.1:8788`
- Built production-like preview: `npm run preview:cf`
- `npm run gate:seed:local-dev` refreshes `/dev-gate` in local D1 and prints both the Vite and Pages URLs plus the local password.

## Runtime Notes

- `GATELET_DB` is required for gate APIs.
- Public create abuse is explicitly locked at `5` attempts per fingerprint per `60` minutes.
- Failed unlock abuse is explicitly locked at `8` failures per gate and fingerprint per `15` minutes.
- CAPTCHA modes require both `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`.
- Stripe support checkout is enabled only when the Stripe keys and price IDs are configured.
- The built-in denied page can render AdSense slots when the AdSense env vars are configured.
- Remote D1 migrations are applied separately with Wrangler when schema changes are ready for production.

## Scope Guardrails

- No accounts
- No creator dashboard
- No analytics dashboard
- No file hosting
- No custom domains
- No API product

Gatelet should stay focused on anonymous link gating and anti-bot friction.

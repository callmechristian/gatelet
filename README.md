# Gatelet

Gatelet puts friction in front of links. Anyone can create a public slug that hides up to five destination links behind a CAPTCHA, a password, or both. Visitors see the links only after they pass the challenge.

Live: https://gatelet.app

It runs entirely on Cloudflare (Pages, Pages Functions, D1, Turnstile). There are no accounts.

Gatelet is not a secure vault or a file host. It is meant for invite links, downloads and similar destinations that should not be handed straight to bots, scrapers and automated AI crawlers.

## How it works

- **Create.** Pick a custom or random slug (3-64 characters), a mode (`captcha`, `password` or `captcha_password`), a retention period and one to five `http`/`https` links. Creation itself is protected by Turnstile when it is configured.
- **Unlock.** The visitor's Turnstile token is verified server-side against Cloudflare's `siteverify` endpoint. Passwords are at least 8 characters and stored as salted PBKDF2-SHA256 hashes (120,000 iterations). A short "Are you an AI?" prompt is also checked server-side before the links are returned. Links never reach the browser before all checks pass.
- **Retention.** Gates expire after 1-365 days (default 30) or can be kept with no expiry date. A gate older than 90 days with no recorded activity in the last 90 days is also deleted. Only gates created through the admin API are exempt from both rules.
- **Rate limits.** Defaults, configurable in `wrangler.jsonc`: 5 create attempts per client per 60 minutes (failed attempts count), and 8 failed unlocks per gate and client per 15 minutes. After 3 consecutive failures a visitor is sent to the built-in `/denied` page. Clients are identified by a SHA-256 hash of their IP address; raw IPs are not stored.
- **Optional extras.** A Stripe-backed support page (`/support`) and AdSense slots on `/denied`, each enabled only when its keys are set.

## Stack

React 19, TypeScript and Vite for the single-page app; Cloudflare Pages Functions for the API (`functions/`); Cloudflare D1 (SQLite) for storage (`migrations/`); Cloudflare Turnstile for CAPTCHA; Wrangler for local runtime and deploys; Vitest for tests.

## Run locally

Requires Node.js 22.

```bash
npm install
cp .dev.vars.example .dev.vars   # Turnstile test keys that always pass
npm run db:migrate:local
npm run dev                      # Vite on :5173, Pages Functions on :8788
npm run gate:seed:local-dev      # creates /dev-gate and prints its password
```

Checks:

```bash
npm run lint
npm run test:unit
npm run smoke:prodlike:local     # builds, runs a production-like preview and walks the create/unlock/deny flows
```

## Deploy your own

1. Create a D1 database: `npx wrangler d1 create gatelet`, then put its ID in `wrangler.jsonc` in place of the one there.
2. Apply the schema: `npm run db:migrate:prod`.
3. Create a Turnstile widget and set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` as Pages secrets.
4. Optional: `GATELET_ADMIN_API_KEY` for `POST /api/gates/admin` (permanent and redirect gates, see `npm run gate:create:permanent -- --help`), the Stripe variables for `/support`, and the AdSense variables for `/denied`. `.dev.vars.example` documents every variable.
5. Deploy: `npm run deploy:cf`, or connect the repository to Cloudflare Pages.

Before running a public instance, replace what belongs to gatelet.app: the domain in `index.html`, `lib/metadata.ts` and `src/App.tsx`, the AdSense account tag in `index.html`, the contact addresses on the legal pages in `src/App.tsx`, and the name and logo (see below).

## License

The source code is licensed under the GNU Affero General Public License v3.0; see [LICENSE](LICENSE). If you run a modified version as a network service, the AGPL requires you to offer its source to that service's users.

The "Gatelet" name, logo and branding are not licensed under the AGPL. Forks and public instances must use their own name and branding.

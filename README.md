# Gatelet

Gatelet puts friction in front of links. Anyone can create a public slug that hides up to five destination links behind a CAPTCHA, a password, or both. Visitors see the links only after they pass the challenge.

Live: https://gatelet.app

It runs entirely on Cloudflare (Pages, Pages Functions, D1, Turnstile). There are no accounts.

Gatelet is not a secure vault or a file host. It is meant for invite links, downloads and similar destinations that should not be handed straight to bots, scrapers and automated AI crawlers.

Gates are friction, not access control. Anyone who gets past the checks, or who guesses a slug, sees the links, and a determined human can always share them. Slugs are public paths (the availability check tells anyone whether a path is taken), so do not put anything behind a gate that you could not live with leaking. Use a long random slug and, for anything sensitive, a long password.

## How it works

- **Create.** Pick a custom or random slug (3-64 characters), a mode (`captcha`, `password` or `captcha_password`), a retention period and one to five `http`/`https` links. Random slugs are 8 characters drawn with `crypto.getRandomValues`. Creation itself is protected by Turnstile when it is configured.
- **Unlock.** The visitor's Turnstile token is verified server-side against Cloudflare's `siteverify` endpoint, and the verdict must name this site's hostname and the widget's action (`create` or `unlock`). Passwords are at least 8 characters and stored as salted PBKDF2-SHA256 hashes (120,000 iterations). A short "Are you an AI?" prompt is also checked server-side before the links are returned. Links never reach the browser before all checks pass.
- **Retention.** Gates expire after 1-365 days (default 30) or can be kept with no expiry date. A gate older than 90 days with no recorded activity in the last 90 days is also deleted. Only gates created through the admin API are exempt from both rules.
- **Rate limits.** All limits are per client, where a client is a SHA-256 hash of its IP address (IPv6 addresses are grouped by their /64 network, so rotating addresses inside one network does not help); raw IPs are not stored. Defaults, all configurable in `wrangler.jsonc` or as Pages variables (`.dev.vars.example` lists every name); a value of `0` turns a limit off:
  - Creating gates: 5 attempts per 60 minutes (failed attempts count). The check and the insert are one atomic statement.
  - Failed unlocks: 8 per gate and client per 15 minutes. After 3 consecutive failures a visitor is sent to the built-in `/denied` page.
  - Wrong passwords across all clients: a password-protected gate refuses further unlock attempts for everyone once it has recorded 100 wrong passwords in the current 60-minute window; it reopens when the next window starts. This stops password guessing from many addresses. Only wrong passwords count (a password is only checked after CAPTCHA, when the gate has one), so a visitor cannot lock a gate with self-reported "Yes" answers or bad CAPTCHA tokens, which only feed the per-client limit above. A determined attacker who really guesses 100 times an hour can still lock a gate temporarily; that is the trade-off.
  - Gate lookups: 300 requests per minute per client (generous, because many visitors can share one address). Slug availability checks: 60 per minute.
  - Support page: 30 reads per minute and 10 checkout attempts per 15 minutes.
- **Housekeeping.** Pages Functions have no scheduler, so expired gates, old events, stale counters and old create attempts are cleaned up by whichever request arrives first after `GATELET_CLEANUP_INTERVAL_MINUTES` (default 15). An expired gate is invisible immediately and its path is freed as soon as someone creates it again. Access events are kept for 90 days.
- **Anti-bot question.** The "Are you an AI?" prompt always expects "No" and is a light joke on top of the real protections (Turnstile, password, rate limits), not a security control.
- **Optional extras.** A Stripe-backed support page (`/support`) and AdSense slots on `/denied`, each enabled only when its keys are set. The support page's funding meter lists a year of Stripe payments, so the result is cached in D1 for `GATELET_SUPPORT_CACHE_MINUTES` (default 15) and a Stripe outage keeps the last good value. Stripe error text is logged, never returned to visitors.
- **Response headers.** `public/_headers` sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` and `Content-Security-Policy: frame-ancestors 'none'`. There is intentionally no full CSP, because Turnstile, Stripe and AdSense load third-party scripts and frames.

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
2. Apply the schema: `npm run db:migrate:prod`. Apply new migrations before deploying code that needs them; the code degrades safely (limits and caches switch off) if a table is missing, but nothing is protected until the migration is applied.
3. Create a Turnstile widget and set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` as Pages secrets.
4. Optional: `GATELET_ADMIN_API_KEY` for `POST /api/gates/admin` (permanent and redirect gates, see `npm run gate:create:permanent -- --help`), the Stripe variables for `/support`, and the AdSense variables for `/denied`. `.dev.vars.example` documents every variable.
5. Deploy: `npm run deploy:cf`, or connect the repository to Cloudflare Pages.

Before running a public instance, replace what belongs to gatelet.app: the domain in `index.html`, `lib/metadata.ts` and `src/App.tsx`, the AdSense account tag in `index.html`, the contact addresses on the legal pages in `src/App.tsx`, and the name and logo (see below).

## License

The source code is licensed under the GNU Affero General Public License v3.0; see [LICENSE](LICENSE). If you run a modified version as a network service, the AGPL requires you to offer its source to that service's users.

The "Gatelet" name, logo and branding are not licensed under the AGPL. Forks and public instances must use their own name and branding.

# Gatelet

Phase 1 scaffold for Gatelet, a Cloudflare-hosted service that gates links behind CAPTCHA, a password, or both.

## Stack

- React 19 + TypeScript + Vite for the client app
- Cloudflare Pages Functions for edge APIs
- Wrangler for local Pages preview and deployment
- D1 migrations for the gate, link, and access-event schema

## Commands

```bash
npm install
npm run dev
npm run build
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

## Phase 1 Focus

- Anonymous gate creation
- Public slug routes on the main domain
- CAPTCHA, password, or combined gating
- Link-only reveals
- Failure redirect path for abusive or failed access attempts

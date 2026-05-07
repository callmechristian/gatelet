# Gatelet TODO

Status snapshot: 2026-05-07

This list maps the current repo state to the roadmap. Items that require real Cloudflare resources, production configuration, or live deployment verification stay unchecked until they are confirmed outside local development.

## Accomplished

### Phase 1 foundation and core flow

- [x] Create the Cloudflare app scaffold
- [x] Configure local Wrangler, Pages, and D1 development setup
- [x] Set up Turnstile integration in the frontend and backend
- [x] Create the initial D1 schema for gates, links, and access events
- [x] Build the public gate route by slug
- [x] Build challenge UI states for CAPTCHA, password, and CAPTCHA + password
- [x] Verify CAPTCHA and password flows locally
- [x] Reveal gated links on success
- [x] Redirect failed attempts to a configurable failure destination, with `/denied` as the built-in fallback

### Phase 1 creator flow

- [x] Build the one-page creator flow
- [x] Support one or more destination links per gate
- [x] Allow custom slugs when available
- [x] Add slug availability checks
- [x] Add random slug generation
- [x] Create gates and return the public URL immediately

### Phase 1 hardening already in place

- [x] Add create rate limits
- [x] Add failed unlock rate limits
- [x] Validate URLs, slugs, modes, and password requirements
- [x] Limit the number of links per gate
- [x] Log creation, failed access, pass, and reveal events
- [x] Add local full-stack development with Vite plus Pages Functions plus D1
- [x] Add deploy, preview, build, lint, and local migration scripts
- [x] Document local setup, Turnstile test keys, and env-configurable abuse thresholds

### Implemented beyond the original Phase 1 roadmap

- [x] Add an optional immediate redirect-on-pass mode instead of always revealing links
- [x] Add automatic gate expiration with configurable retention windows
- [x] Add inactivity-based cleanup for gates with over 90 days without traffic

## Still Needed For Phase 1 Launch

- [ ] Replace the local synthetic D1 configuration with the real production D1 database details
- [ ] Apply D1 migrations to the production database
- [ ] Do the first real Cloudflare production deploy and verify the deployed app
- [ ] Connect the production domain to Cloudflare
- [ ] Configure production Turnstile keys
- [ ] Configure the real failed-access ad redirect destination
- [x] Add the donation link in the product footer or about area
- [ ] Configure the final donation destination
- [x] Add the minimal footer or about copy called for in Milestone 4
- [ ] Finalize deploy workflow and production checks
- [ ] Verify or set the final production abuse-threshold values
- [x] Add legal basics: privacy, terms, abuse contact
- [x] Smoke test gate creation in a production-like environment
- [x] Smoke test successful gated access in a production-like environment
- [x] Smoke test failed-access redirect behavior in a production-like environment
- [x] Smoke test slug collision handling in a production-like environment

## Later Roadmap Backlog

### Phase 2: Expand the payload types

- [ ] Support revealed text blocks or notes
- [ ] Support simple file download gating
- [x] Add expiring gates
- [ ] Add optional one-time access gates
- [ ] Add better abuse review tooling

### Phase 3: Lightweight creator management

- [ ] Add optional user accounts
- [ ] Add a creator dashboard
- [ ] Allow editing and disabling existing gates
- [ ] Add access metrics
- [ ] Add saved defaults for future gates

### Phase 4: Monetization and reliability improvements

- [ ] Improve ad handling rules for abuse traffic
- [ ] Add improved moderation tools
- [ ] Add stronger anti-abuse heuristics
- [ ] Add better observability and alerting

## Current Priority Order

- [ ] Finish the remaining Phase 1 launch checklist items first
- [ ] Deploy and validate the product on real Cloudflare infrastructure
- [ ] Add donation and legal basics before calling Phase 1 production-ready
- [ ] Defer Phase 2 through Phase 4 work until the anonymous launch flow is live
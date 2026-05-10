# Gatelet TODO

Current focus: harden the shipped anonymous link-gating product without expanding scope.

## Next

- [x] Verify and lock the final production abuse-threshold values.
- [x] Add `noindex`, `nofollow`, and `noarchive` behavior for slug routes and `/denied` while keeping the homepage, support page, and legal pages crawlable.
- [x] Remove the client-only AI question or enforce it server-side so it cannot be bypassed by direct API calls.
- [x] Count invalid and failed public gate-create attempts toward create-abuse limits, not just successful creates.
- [x] Raise the password floor and add clearer password-strength guidance in the creator UI.

## Later: Broaden Gatelet Beyond Links

Only pursue these after the current hardening work is complete and the anonymous link-gating flow is stable in production.

### Product Positioning

- [ ] Reframe Gatelet as a fast protected reveal page, not just a link gate.
- [ ] Tighten the core promise around sharing links, notes, files, codes, event details, and other small payloads behind friction.
- [ ] Keep the product anonymous, fast to create, and lightweight even as payload types expand.

### Core Model Expansion

- [ ] Generalize the data model from "gate reveals links" to "gate reveals one or more items."
- [ ] Support revealed text blocks or notes.
- [ ] Support revealed code blocks for coupon codes, invite codes, beta keys, or one-time instructions.
- [ ] Support one-time claim items so each successful visitor can receive a unique code from a pool.
- [ ] Support revealed contact cards and simple event details.
- [ ] Support grouped resource packs that can mix multiple reveal-item types in one gate.
- [ ] Evaluate a pre-reveal form step for collecting basic visitor info before showing the payload.

### Access And Delivery Features

- [ ] Add expiry presets and custom expiration windows for gates.
- [ ] Add one-time access mode.
- [ ] Add a maximum successful-unlocks limit per gate.
- [ ] Add optional burn-after-read behavior for low-risk text payloads.
- [ ] Keep CAPTCHA, password, and combined challenge modes available for all reveal types.
- [ ] Improve slug generation with more memorable shareable slugs.

### Creator Experience Without Accounts

- [ ] Add a richer reveal-page editor with title, description, item ordering, and optional lightweight theming.
- [ ] Add a public preview before final creation.
- [ ] Generate a creator recovery or management token so gates can be edited, disabled, or deleted without full accounts.
- [ ] Add a copy-ready share card and downloadable QR code for every created gate.
- [ ] Add an abuse-report action on every public gate.

### Template-Driven Use Cases

- [ ] Add an Invite Gate template for Discord, Telegram, WhatsApp, beta, and community invites.
- [ ] Add a Download Gate template for small PDFs, ZIPs, templates, and asset packs.
- [ ] Add a Code Gate template for coupons, license-like keys, and access codes.
- [ ] Add an Event Gate template for private venue details, schedules, maps, and calendar links.
- [ ] Add a Supporter Gate template for revealing downloads or bonuses after a support or donation action.
- [ ] Add a Classroom Gate template for answer keys, resource packs, and assignment links.
- [ ] Add a QR Gate workflow optimized for printable or offline sharing.

### Monetization And Validation

- [ ] Keep a free anonymous tier with clear limits.
- [ ] Test a paid one-off "extended gate" for longer expiry, more unlocks, or larger payload limits.
- [ ] Explore support-checkout-before-reveal flows for creators who want lightweight monetization.
- [ ] Explore branded QR or export assets as a paid upgrade.
- [ ] Delay subscriptions and full accounts until repeat usage proves they are necessary.
- [ ] If repeat usage proves real demand, explore optional creator accounts and a lightweight dashboard later.

### Suggested Sequence

- [ ] Phase 2: convert links into generic reveal items.
- [ ] Phase 2: ship text and code reveal items first.
- [ ] Phase 2: ship expiry, max unlocks, and creator recovery tokens.
- [ ] Phase 2: ship QR code generation and sharing assets.
- [ ] Phase 3: add small gated file downloads only after stronger abuse controls and moderation safeguards are in place.
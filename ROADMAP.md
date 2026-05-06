# Gatelet Roadmap

## Product Direction

Gatelet is a minimal SaaS for putting friction in front of links and content.

The initial product goal is simple:

- Gate one or more destination links behind a CAPTCHA, a password, or both.
- Keep the user flow anonymous for creators and visitors.
- Run fully on Cloudflare.
- Stay minimal in design and fast to ship.

This is not a secure vault product. The purpose is lightweight gating for invite links, downloads, and other destinations that should not be directly exposed.

## Guiding Principles

- Ship the smallest useful version first.
- No accounts in the first phase.
- One-page experience for both visitors and creators.
- Prefer operational simplicity over feature breadth.
- Monetize lightly with donations and ad traffic from abusive or failed access attempts.

## Phase 1: Anonymous Link Gating Launch

### Goal

Launch a production-ready no-account workflow where anyone can create a gated URL on Gatelet and share it immediately.

### User Experience

The product starts as a one-page app with two primary flows.

#### 1. Visitor Flow

- Visitor lands on `www.gatelet.com/[name-or-id]`.
- Page shows the gate challenge for that resource.
- Challenge options are:
  - CAPTCHA
  - Password
  - CAPTCHA + password
- On success, the page reveals the gated destination links.
- On failure, the visitor is redirected to an ad page.

#### 2. Creator Flow

- A small footer link or button reads `Gate your own link`.
- Clicking it opens the creator form on the same page or in a lightweight modal/section.
- Creator can paste one or more links as a list.
- Creator chooses a public access path on the Gatelet domain:
  - Example: `www.gatelet.com/my-invite`
  - Example: `www.gatelet.com/a7x9k2`
- Creator can click a button to generate a random name or ID.
- Creator selects one protection mode:
  - CAPTCHA
  - Password
  - CAPTCHA + password
- After submission, Gatelet creates the public URL and returns it immediately for copying and sharing.

### Phase 1 Scope

Included:

- Public gate page for anonymous visitors
- Anonymous gate creation form
- Support for multiple destination links in one gate
- Custom slug when available
- Random slug generation
- CAPTCHA mode
- Password mode
- CAPTCHA + password mode
- Reveal destination links after successful access
- Redirect failures to an ad page
- Basic abuse controls
- Fully deployed on Cloudflare
- Donation link in the product footer or about area

Not included:

- User accounts
- Creator dashboards
- Link analytics dashboards
- File uploads
- Text or content hosting beyond revealed links
- Teams or shared management
- Custom domains
- Paid subscriptions
- API access

### Functional Requirements

#### Gate Creation

- Accept a list of one or more destination URLs.
- Validate URLs and reject malformed entries.
- Store the selected protection mode.
- Require a password value when password protection is enabled.
- Allow a custom slug if it is unique and allowed.
- Offer random slug generation.
- Return the final shareable Gatelet URL immediately after creation.

#### Gate Access

- Resolve the requested slug.
- Render the proper challenge based on gate settings.
- Verify Cloudflare Turnstile for CAPTCHA flows.
- Verify password for password flows.
- Reveal the stored links only after successful validation.
- Redirect failed attempts to the ad page.

#### Abuse Controls

- Rate limit gate creation.
- Rate limit repeated failed access attempts.
- Block obviously malformed or unsafe URLs.
- Limit the number of links per gate.
- Add basic logging for creation attempts, successful access, and failed access.

### Technical Direction For Phase 1

Cloudflare-native stack:

- Frontend: single-page app served on Cloudflare Pages
- Backend/API: Cloudflare Workers
- CAPTCHA: Cloudflare Turnstile
- Data store: Cloudflare D1 for gate records and access events
- Fast edge state or throttling support: KV if needed for rate limiting
- Deployments: Cloudflare Pages + Workers with Git-based deploys

Suggested data model:

- `gates`
  - `id`
  - `slug`
  - `mode` (`captcha`, `password`, `captcha_password`)
  - `password_hash` (nullable)
  - `created_at`
  - `status`
- `gate_links`
  - `id`
  - `gate_id`
  - `position`
  - `destination_url`
- `access_events`
  - `id`
  - `gate_id`
  - `event_type`
  - `ip_hash`
  - `user_agent`
  - `created_at`

### Delivery Milestones

#### Milestone 1: Foundation

- Create the Cloudflare app scaffold
- Configure environments and secrets
- Set up Turnstile integration
- Create the initial D1 schema
- Deploy a hello-world build to production

#### Milestone 2: Core Gate Flow

- Build public gate route by slug
- Build challenge UI states
- Verify CAPTCHA and password flows
- Reveal gated links on success
- Redirect failures to ad page

#### Milestone 3: Anonymous Creator Flow

- Build `Gate your own link` entry point
- Build one-page creation form
- Add slug availability checks
- Add random slug generation
- Create and return public URLs

#### Milestone 4: Harden And Launch

- Add rate limits
- Add creation and access validation
- Add logging and error handling
- Add donation link and simple marketing copy
- Finalize deploy workflow and production checks

### Launch Checklist

- Production domain connected to Cloudflare
- Turnstile keys configured
- D1 migrations applied
- Ad redirect destination configured
- Donation destination configured
- Basic abuse thresholds configured
- Legal basics added: privacy, terms, abuse contact
- Smoke test for create, access success, access failure, and slug collisions

## Phase 2: Expand The Payload Types

After the anonymous link-gating launch is stable, extend what a gate can reveal.

Target additions:

- Revealed text blocks or notes
- Simple file download gating
- Expiring gates
- Optional one-time access gates
- Better abuse review tooling

The core rule for Phase 2 is to preserve the same gate model while broadening the reveal payload.

## Phase 3: Lightweight Creator Management

Only introduce accounts once the anonymous workflow proves demand.

Target additions:

- Optional user accounts
- Creator dashboard
- Edit and disable existing gates
- Access metrics
- Saved defaults for future gates

Accounts should be an enhancement, not a prerequisite for the product to work.

## Phase 4: Monetization And Reliability Improvements

Once usage exists, improve the business and operational layer.

Target additions:

- Better ad handling rules for abuse traffic
- Optional premium features if the free model needs support
- Improved moderation tools
- Stronger anti-abuse heuristics
- Better observability and alerting

## Immediate Next Build Target

The first shipped version should do exactly this well:

- Let someone create a Gatelet URL anonymously
- Gate a list of links behind CAPTCHA, password, or both
- Reveal those links after passing the challenge
- Redirect failed attempts to the ad page
- Keep the interface minimal and deploy it fully on Cloudflare

If a feature does not directly help that flow, it belongs in a later phase.
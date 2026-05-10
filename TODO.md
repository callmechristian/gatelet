# Gatelet TODO

Current focus: harden the shipped anonymous link-gating product without expanding scope.

## Next

- [ ] Verify and lock the final production abuse-threshold values.
- [ ] Add `noindex`, `nofollow`, and `noarchive` behavior for slug routes and `/denied` while keeping the homepage, support page, and legal pages crawlable.
- [ ] Remove the client-only AI question or enforce it server-side so it cannot be bypassed by direct API calls.
- [ ] Count invalid and failed public gate-create attempts toward create-abuse limits, not just successful creates.
- [ ] Raise the password floor and add clearer password-strength guidance in the creator UI.
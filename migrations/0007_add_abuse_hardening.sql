-- Abuse hardening: indexes for the throttled cleanup and failure counting,
-- plus small tables for request counters, the cleanup marker and the support
-- coverage cache.

CREATE INDEX IF NOT EXISTS idx_gates_created_at ON gates(created_at);

CREATE INDEX IF NOT EXISTS idx_access_events_gate_type_created_at
  ON access_events(gate_id, event_type, created_at);

CREATE INDEX IF NOT EXISTS idx_create_attempts_created_at
  ON create_attempts(created_at);

CREATE INDEX IF NOT EXISTS idx_gate_unlock_challenges_expires_at
  ON gate_unlock_challenges(expires_at);

-- Fixed-window request counters (lookups, availability checks, support).
CREATE TABLE IF NOT EXISTS request_counters (
  scope_key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (scope_key, window_start)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS idx_request_counters_window_start
  ON request_counters(window_start);

-- Marker rows for work that must run at most once per interval (cleanup).
CREATE TABLE IF NOT EXISTS maintenance_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Cached support funding meter so /api/support does not list Stripe on every request.
CREATE TABLE IF NOT EXISTS support_cache (
  cache_key TEXT PRIMARY KEY,
  payload TEXT NOT NULL DEFAULT '',
  fetched_at INTEGER NOT NULL DEFAULT 0,
  refresh_lock_until INTEGER NOT NULL DEFAULT 0
);

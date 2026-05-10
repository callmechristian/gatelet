CREATE TABLE IF NOT EXISTS create_attempts (
  id TEXT PRIMARY KEY,
  fingerprint_hash TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_create_attempts_fingerprint_created_at
  ON create_attempts(fingerprint_hash, created_at);
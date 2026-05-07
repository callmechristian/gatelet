ALTER TABLE gates ADD COLUMN expires_at TEXT;

CREATE INDEX IF NOT EXISTS idx_gates_expires_at ON gates(expires_at);
CREATE TABLE IF NOT EXISTS gate_unlock_challenges (
  id TEXT PRIMARY KEY,
  gate_id TEXT NOT NULL,
  fingerprint_hash TEXT,
  answer_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (gate_id) REFERENCES gates(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_gate_unlock_challenges_gate_id_expires_at
  ON gate_unlock_challenges(gate_id, expires_at);
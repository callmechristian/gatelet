PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS gates (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  mode TEXT NOT NULL CHECK (mode IN ('captcha', 'password', 'captcha_password')),
  password_hash TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  destination_count INTEGER NOT NULL DEFAULT 0 CHECK (destination_count >= 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (mode = 'captcha' AND password_hash IS NULL) OR
    (mode IN ('password', 'captcha_password') AND password_hash IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS gate_links (
  id TEXT PRIMARY KEY,
  gate_id TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  destination_url TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (gate_id) REFERENCES gates(id) ON DELETE CASCADE,
  UNIQUE (gate_id, position)
);

CREATE TABLE IF NOT EXISTS access_events (
  id TEXT PRIMARY KEY,
  gate_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('create', 'pass', 'fail', 'reveal')),
  ip_hash TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (gate_id) REFERENCES gates(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_gates_slug ON gates(slug);
CREATE INDEX IF NOT EXISTS idx_gate_links_gate_id ON gate_links(gate_id);
CREATE INDEX IF NOT EXISTS idx_access_events_gate_id ON access_events(gate_id);
CREATE INDEX IF NOT EXISTS idx_access_events_created_at ON access_events(created_at);
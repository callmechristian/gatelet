ALTER TABLE gates ADD COLUMN is_admin_permanent INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_gates_admin_permanent ON gates(is_admin_permanent);
ALTER TABLE gates
ADD COLUMN pass_action TEXT NOT NULL DEFAULT 'reveal'
CHECK (pass_action IN ('reveal', 'redirect'));
CREATE TABLE scheduler_state (
  id INTEGER PRIMARY KEY CHECK(id=1),
  policy_month TEXT,
  policy_started INTEGER,
  policy_active INTEGER NOT NULL DEFAULT 0,
  policy_initialized INTEGER NOT NULL DEFAULT 0,
  gmail_cycle INTEGER NOT NULL DEFAULT 0,
  gmail_started INTEGER,
  gmail_active INTEGER NOT NULL DEFAULT 0
);
INSERT INTO scheduler_state(id) VALUES(1);
ALTER TABLE gmail_accounts ADD COLUMN completed_cycle INTEGER NOT NULL DEFAULT 0;

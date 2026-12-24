CREATE TABLE portfolio_imports (
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  cursor INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'pending',
  lease_until INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(agent_id,message_id)
);
CREATE TABLE portfolio_entries (
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  data_cipher TEXT NOT NULL,
  PRIMARY KEY(agent_id,id)
);
CREATE INDEX portfolio_entries_date ON portfolio_entries(agent_id,received_at DESC);
-- Re-fetch existing reports to recover PDF column positions.
INSERT OR IGNORE INTO gmail_jobs(email,message_id,reprocess) SELECT email,message_id,1 FROM gmail_reports;
UPDATE gmail_accounts SET manual_requested_at=COALESCE(manual_requested_at,unixepoch()*1000),next_sync_at=0 WHERE failures=0;

CREATE TABLE payment_activity_index (
  agent_id TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  dispatch_id TEXT NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  dispatched_at INTEGER NOT NULL DEFAULT 0,
  group_key TEXT,
  match_key TEXT,
  period_key TEXT,
  adjustment_key TEXT,
  branch_key TEXT,
  due_ms INTEGER,
  PRIMARY KEY (agent_id, entry_id),
  FOREIGN KEY (agent_id, entry_id) REFERENCES portfolio_entries(agent_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX payment_activity_dispatch ON payment_activity_index(dispatch_id);
CREATE INDEX payment_activity_groups ON payment_activity_index(agent_id,group_key,due_ms);
CREATE INDEX payment_activity_matches ON payment_activity_index(agent_id,match_key) WHERE match_key IS NOT NULL;
CREATE INDEX payment_activity_pending ON payment_activity_index(dispatched_at) WHERE group_key IS NULL;

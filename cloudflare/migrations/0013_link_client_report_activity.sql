ALTER TABLE portfolio_entries ADD COLUMN policy_hash TEXT;
ALTER TABLE portfolio_entries ADD COLUMN link_checked INTEGER NOT NULL DEFAULT 0;
CREATE INDEX portfolio_entry_policy ON portfolio_entries(agent_id,policy_hash,received_at DESC);
CREATE INDEX portfolio_entry_unlinked ON portfolio_entries(agent_id) WHERE link_checked=0;
CREATE TABLE portfolio_link_state (
  id INTEGER PRIMARY KEY CHECK(id=1),
  heartbeat INTEGER NOT NULL DEFAULT 0
);
INSERT INTO portfolio_link_state(id,heartbeat) VALUES (1,0);

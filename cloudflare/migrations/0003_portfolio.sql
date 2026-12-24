CREATE TABLE agents (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  ocr_enabled INTEGER NOT NULL DEFAULT 0,
  contact_enabled INTEGER NOT NULL DEFAULT 0
);
INSERT INTO agents(id,email,created_at) SELECT email,email,0 FROM gmail_accounts;
ALTER TABLE gmail_accounts ADD COLUMN access_cipher TEXT;
ALTER TABLE gmail_accounts ADD COLUMN access_expires INTEGER;
ALTER TABLE gmail_accounts ADD COLUMN history_id TEXT;
ALTER TABLE gmail_accounts ADD COLUMN history_page TEXT;
ALTER TABLE gmail_jobs ADD COLUMN reprocess INTEGER NOT NULL DEFAULT 0;
CREATE TABLE clients (
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  identity_hash TEXT NOT NULL,
  profile_cipher TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(agent_id,id),
  UNIQUE(agent_id,identity_hash)
);
CREATE TABLE client_policies (
  agent_id TEXT NOT NULL,
  id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  policy_hash TEXT NOT NULL,
  data_cipher TEXT NOT NULL,
  due_date TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(agent_id,id),
  UNIQUE(agent_id,policy_hash),
  FOREIGN KEY(agent_id,client_id) REFERENCES clients(agent_id,id) ON DELETE CASCADE
);
CREATE INDEX policies_due ON client_policies(agent_id,due_date);
CREATE TABLE portfolio_search (
  agent_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  PRIMARY KEY(agent_id,client_id,token_hash),
  FOREIGN KEY(agent_id,client_id) REFERENCES clients(agent_id,id) ON DELETE CASCADE
);
CREATE INDEX portfolio_search_lookup ON portfolio_search(agent_id,token_hash,client_id);
CREATE TABLE portfolio_drafts (
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  data_cipher TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','accepted','dismissed')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(agent_id,id)
);
CREATE INDEX drafts_pending ON portfolio_drafts(agent_id,state,created_at DESC);
CREATE TABLE portfolio_attachments (
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  content_hash TEXT NOT NULL,
  text_cipher TEXT NOT NULL,
  PRIMARY KEY(agent_id,content_hash)
);
CREATE TABLE sync_runs (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  outcome TEXT NOT NULL,
  imported INTEGER NOT NULL DEFAULT 0,
  error_code TEXT
);
CREATE INDEX sync_runs_agent ON sync_runs(agent_id,started_at DESC);
CREATE TABLE processing_errors (
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  code TEXT NOT NULL,
  attempts INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(agent_id,message_id)
);

CREATE TABLE gmail_accounts (
  email TEXT PRIMARY KEY,
  refresh_cipher TEXT NOT NULL,
  scan_token TEXT,
  scan_after INTEGER,
  scan_started INTEGER,
  watermark INTEGER,
  next_sync_at INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER NOT NULL DEFAULT 0,
  lease_owner TEXT,
  last_sync_at INTEGER,
  last_error TEXT,
  failures INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE gmail_oauth_flows (
  state_hash TEXT PRIMARY KEY,
  verifier_cipher TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE gmail_sessions (
  session_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL REFERENCES gmail_accounts(email) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX gmail_sessions_expiry ON gmail_sessions(expires_at);
CREATE TABLE gmail_jobs (
  email TEXT NOT NULL REFERENCES gmail_accounts(email) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  next_at INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(email, message_id)
);
CREATE INDEX gmail_jobs_due ON gmail_jobs(email, next_at);
CREATE TABLE gmail_reports (
  email TEXT NOT NULL REFERENCES gmail_accounts(email) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  report_type TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  report_cipher TEXT NOT NULL,
  summary_cipher TEXT NOT NULL,
  reviewed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(email, message_id)
);
CREATE INDEX gmail_reports_date ON gmail_reports(email, received_at DESC);
CREATE TABLE gmail_report_policies (
  email TEXT NOT NULL,
  message_id TEXT NOT NULL,
  policy_hash TEXT NOT NULL,
  PRIMARY KEY(email, message_id, policy_hash),
  FOREIGN KEY(email, message_id) REFERENCES gmail_reports(email, message_id) ON DELETE CASCADE
);
CREATE INDEX gmail_policy_lookup ON gmail_report_policies(email, policy_hash, message_id);

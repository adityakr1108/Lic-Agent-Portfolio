ALTER TABLE client_policies ADD COLUMN due_month TEXT;
CREATE INDEX policies_due_month ON client_policies(agent_id,due_month);
ALTER TABLE portfolio_imports ADD COLUMN generation INTEGER NOT NULL DEFAULT 1;
ALTER TABLE portfolio_imports ADD COLUMN active_generation INTEGER NOT NULL DEFAULT 0;
ALTER TABLE portfolio_entries ADD COLUMN generation INTEGER NOT NULL DEFAULT 0;
CREATE TABLE gmail_report_revisions (
  email TEXT NOT NULL REFERENCES gmail_accounts(email) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  revision_id TEXT NOT NULL,
  saved_at INTEGER NOT NULL,
  report_cipher TEXT NOT NULL,
  summary_cipher TEXT NOT NULL,
  PRIMARY KEY(email,message_id,revision_id)
);
-- Re-read the two LIC report formats with the updated column mappings.
INSERT INTO gmail_jobs(email,message_id,reprocess)
  SELECT email,message_id,1 FROM gmail_reports WHERE report_type IN ('Commission bill','Premium due list')
  ON CONFLICT(email,message_id) DO UPDATE SET reprocess=1,next_at=0;
UPDATE gmail_accounts SET manual_requested_at=COALESCE(manual_requested_at,unixepoch()*1000),
  next_sync_at=CASE WHEN failures=0 THEN 0 ELSE next_sync_at END;

ALTER TABLE gmail_jobs ADD COLUMN dispatch_id TEXT;
ALTER TABLE gmail_jobs ADD COLUMN dispatched_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE gmail_jobs ADD COLUMN lease_until INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX gmail_dispatch_id ON gmail_jobs(dispatch_id) WHERE dispatch_id IS NOT NULL;
ALTER TABLE portfolio_imports ADD COLUMN dispatch_id TEXT;
ALTER TABLE portfolio_imports ADD COLUMN dispatched_at INTEGER NOT NULL DEFAULT 0;
UPDATE portfolio_imports SET dispatch_id=lower(hex(randomblob(16))) WHERE dispatch_id IS NULL;
CREATE UNIQUE INDEX portfolio_dispatch_id ON portfolio_imports(dispatch_id) WHERE dispatch_id IS NOT NULL;
-- Scan the full sender history once with the expanded sender-only query.
UPDATE gmail_accounts SET scan_token=NULL,scan_started=NULL,scan_after=NULL,watermark=NULL,
  history_id=NULL,history_page=NULL,manual_requested_at=COALESCE(manual_requested_at,unixepoch()*1000),
  next_sync_at=CASE WHEN failures=0 THEN 0 ELSE next_sync_at END;

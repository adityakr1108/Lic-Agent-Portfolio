ALTER TABLE portfolio_imports ADD COLUMN layout_summary TEXT;
INSERT INTO gmail_jobs(email,message_id,reprocess)
  SELECT agent_id,message_id,1 FROM portfolio_imports WHERE state='unrecognized'
  ON CONFLICT(email,message_id) DO UPDATE SET reprocess=1,next_at=0;
UPDATE gmail_accounts SET manual_requested_at=COALESCE(manual_requested_at,unixepoch()*1000),next_sync_at=0 WHERE failures=0;

-- Re-read existing premium due reports to populate the complete payment cards.
INSERT INTO gmail_jobs(email,message_id,reprocess)
  SELECT email,message_id,1 FROM gmail_reports WHERE report_type='Premium due list'
  ON CONFLICT(email,message_id) DO UPDATE SET reprocess=1,next_at=0;
UPDATE gmail_accounts
  SET manual_requested_at=COALESCE(manual_requested_at,unixepoch()*1000),
      next_sync_at=CASE WHEN failures=0 THEN 0 ELSE next_sync_at END
  WHERE email IN (SELECT email FROM gmail_reports WHERE report_type='Premium due list');

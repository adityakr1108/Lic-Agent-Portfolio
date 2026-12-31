-- Avoid re-scanning the complete portfolio every minute after backfill finishes.
CREATE TABLE payment_backfill_state (
  id INTEGER PRIMARY KEY CHECK (id=1),
  revision INTEGER NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0
);
INSERT INTO payment_backfill_state(id) VALUES (1);
CREATE TRIGGER payment_backfill_entry_insert AFTER INSERT ON portfolio_entries
BEGIN
  UPDATE payment_backfill_state SET revision=revision+1,done=0 WHERE id=1;
END;
CREATE TRIGGER payment_backfill_generation AFTER UPDATE OF active_generation ON portfolio_imports
WHEN OLD.active_generation IS NOT NEW.active_generation
BEGIN
  UPDATE payment_backfill_state SET revision=revision+1,done=0 WHERE id=1;
END;
CREATE TRIGGER payment_backfill_report AFTER UPDATE OF report_type ON gmail_reports
WHEN OLD.report_type IS NOT NEW.report_type
BEGIN
  UPDATE payment_backfill_state SET revision=revision+1,done=0 WHERE id=1;
END;
CREATE INDEX payment_activity_unindexed_agent ON payment_activity_index(agent_id,entry_id) WHERE group_key IS NULL;
CREATE INDEX portfolio_entries_message_generation ON portfolio_entries(agent_id,message_id,generation);
CREATE INDEX portfolio_imports_pending_lease ON portfolio_imports(lease_until,message_id) WHERE state='pending';
CREATE INDEX portfolio_imports_pending_dispatch ON portfolio_imports(dispatched_at,lease_until) WHERE state='pending' AND dispatch_id IS NOT NULL;
CREATE INDEX gmail_jobs_unassigned ON gmail_jobs(email) WHERE dispatch_id IS NULL;
CREATE INDEX gmail_jobs_dispatch_due ON gmail_jobs(dispatched_at,next_at,lease_until);

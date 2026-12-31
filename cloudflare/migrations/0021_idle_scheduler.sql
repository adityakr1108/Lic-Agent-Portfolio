ALTER TABLE scheduler_state ADD COLUMN catalog_check_at INTEGER NOT NULL DEFAULT 0;
CREATE INDEX gmail_manual_pending ON gmail_accounts(manual_requested_at) WHERE manual_requested_at IS NOT NULL;

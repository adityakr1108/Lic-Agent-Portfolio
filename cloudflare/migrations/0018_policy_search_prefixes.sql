ALTER TABLE client_policies ADD COLUMN prefix_indexed INTEGER NOT NULL DEFAULT 0;
CREATE INDEX policies_prefix_pending ON client_policies(prefix_indexed);

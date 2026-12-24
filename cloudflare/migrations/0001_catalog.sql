CREATE TABLE pipeline_lock (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  owner TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0
);
INSERT INTO pipeline_lock (id) VALUES (1);

CREATE TABLE sources (
  source_key TEXT PRIMARY KEY,
  generation TEXT,
  previous_generation TEXT,
  needs_reconcile INTEGER NOT NULL DEFAULT 0,
  last_success_at INTEGER,
  next_check_at INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);

CREATE TABLE memberships (
  source_key TEXT NOT NULL,
  generation TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  listing_json TEXT NOT NULL,
  PRIMARY KEY (source_key, generation, plan_id)
);
CREATE INDEX memberships_plan ON memberships (plan_id);

CREATE TABLE plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  plan_no TEXT,
  uin TEXT,
  category TEXT NOT NULL,
  status TEXT NOT NULL,
  listing_json TEXT NOT NULL,
  listing_hash TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  details_hash TEXT NOT NULL DEFAULT '',
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  details_checked_at INTEGER,
  next_detail_at INTEGER NOT NULL DEFAULT 0,
  detail_failures INTEGER NOT NULL DEFAULT 0,
  detail_error TEXT
);
CREATE INDEX plans_detail_due ON plans (next_detail_at);
CREATE INDEX plans_category_status ON plans (category, status);

CREATE TABLE plan_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('listing', 'details')),
  content_hash TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  observed_at INTEGER NOT NULL
);
CREATE INDEX revisions_plan ON plan_revisions (plan_id, id DESC);

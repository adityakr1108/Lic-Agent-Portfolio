CREATE TABLE nav_snapshots (
  id TEXT PRIMARY KEY,
  nav_date TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  row_count INTEGER NOT NULL,
  UNIQUE(nav_date, content_hash)
);
CREATE INDEX nav_snapshots_date ON nav_snapshots(nav_date, fetched_at);
CREATE TABLE nav_values (
  snapshot_id TEXT NOT NULL REFERENCES nav_snapshots(id),
  plan_no TEXT NOT NULL,
  sfin TEXT NOT NULL,
  plan_name TEXT NOT NULL,
  launch_date TEXT,
  fund_name TEXT NOT NULL,
  face_value TEXT NOT NULL,
  nav TEXT NOT NULL,
  repurchase TEXT NOT NULL,
  sale TEXT NOT NULL,
  PRIMARY KEY(snapshot_id, plan_no, sfin)
);
CREATE INDEX nav_values_sfin ON nav_values(sfin, plan_no, snapshot_id);
CREATE INDEX nav_values_plan ON nav_values(snapshot_id, plan_no);
CREATE TABLE nav_scheduler (
  id INTEGER PRIMARY KEY CHECK(id=1),
  current_snapshot_id TEXT REFERENCES nav_snapshots(id),
  last_checked_at INTEGER,
  next_check_at INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  lease_token TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0
);
INSERT INTO nav_scheduler(id) VALUES(1);

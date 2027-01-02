-- Transactional outbox: one row per confirmed transition and configured destination.
-- The webhook credential never enters D1; only its one-way SHA-256 fingerprint.
CREATE TABLE alert_outbox (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('OPENED','RECOVERED')),
  kind TEXT NOT NULL CHECK (kind IN ('DOWN','SLOW')),
  monitor_name TEXT NOT NULL CHECK(length(monitor_name) BETWEEN 1 AND 80),
  opened_at INTEGER NOT NULL,
  occurred_at INTEGER NOT NULL,
  recipient TEXT NOT NULL CHECK(length(recipient)=64),
  created_at INTEGER NOT NULL,
  next_attempt_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','SENDING','SENT','FAILED','UNCERTAIN')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 6),
  lease_token TEXT,
  lease_until INTEGER,
  finished_at INTEGER,
  last_error TEXT CHECK(last_error IS NULL OR length(last_error)<=32),
  UNIQUE(incident_id,event)
);
CREATE INDEX alert_due_idx ON alert_outbox(recipient,status,next_attempt_at,created_at);
CREATE INDEX alert_cleanup_idx ON alert_outbox(created_at);
CREATE INDEX alert_lease_idx ON alert_outbox(status,lease_until);
CREATE INDEX alert_throttle_idx ON alert_outbox(recipient,last_error,next_attempt_at);

CREATE TABLE monitors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 80),
  url TEXT NOT NULL UNIQUE,
  host TEXT NOT NULL UNIQUE,
  interval_seconds INTEGER NOT NULL CHECK(interval_seconds BETWEEN 300 AND 3600 AND interval_seconds % 300 = 0),
  slow_ms INTEGER NOT NULL CHECK(slow_ms BETWEEN 100 AND 10000),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  public_visible INTEGER NOT NULL DEFAULT 0 CHECK(public_visible IN (0,1)),
  revision INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  next_check_at INTEGER NOT NULL,
  lease_token TEXT,
  current_state TEXT NOT NULL DEFAULT 'PENDING' CHECK(current_state IN ('PENDING','UP','SLOW','DOWN','BACKOFF','RESTRICTED','REDIRECT','BLOCKED','PAUSED')),
  last_checked_at INTEGER,
  last_latency_ms INTEGER CHECK(last_latency_ms IS NULL OR last_latency_ms>=0),
  last_http_status INTEGER CHECK(last_http_status IS NULL OR last_http_status BETWEEN 100 AND 599)
);
CREATE INDEX monitors_due_idx ON monitors(next_check_at) WHERE enabled=1;
CREATE TABLE checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  monitor_id TEXT NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  checked_at INTEGER NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('UP','SLOW','DOWN','BACKOFF','RESTRICTED','REDIRECT','BLOCKED')),
  latency_ms INTEGER CHECK(latency_ms IS NULL OR latency_ms>=0),
  http_status INTEGER CHECK(http_status IS NULL OR http_status BETWEEN 100 AND 599),
  reason TEXT NOT NULL CHECK(length(reason)<=120)
);
CREATE INDEX checks_monitor_time_idx ON checks(monitor_id,checked_at DESC,id DESC);
CREATE INDEX checks_time_idx ON checks(checked_at);
CREATE TABLE incidents (
  id TEXT PRIMARY KEY,
  monitor_id TEXT NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('SLOW','DOWN')),
  opened_at INTEGER NOT NULL,
  resolved_at INTEGER,
  resolution TEXT CHECK(resolution IS NULL OR resolution IN ('RECOVERED','PAUSED')),
  CHECK(resolved_at IS NULL OR resolved_at>=opened_at)
);
CREATE UNIQUE INDEX incidents_open_idx ON incidents(monitor_id) WHERE resolved_at IS NULL;
CREATE INDEX incidents_time_idx ON incidents(opened_at DESC);
CREATE TABLE snapshots (name TEXT PRIMARY KEY, generated_at INTEGER NOT NULL, payload TEXT NOT NULL);
INSERT INTO monitors(id,name,url,host,interval_seconds,slow_ms,public_visible,created_at,next_check_at) VALUES
 ('8c8c3342-11b0-4a39-b4e2-000000000001','Portfólio','https://tfelix.dev/','tfelix.dev',300,1000,1,unixepoch()*1000,0),
 ('8c8c3342-11b0-4a39-b4e2-000000000002','Nimbo','https://nimbo.tfelix.dev/','nimbo.tfelix.dev',300,1000,1,unixepoch()*1000,0);

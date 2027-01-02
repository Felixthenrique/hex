-- Per-monitor incident history no longer needs to scan other monitors' incidents.
CREATE INDEX IF NOT EXISTS incidents_monitor_time_idx ON incidents(monitor_id,opened_at DESC);
-- Recover any pre-existing, unbounded Retry-After values without deleting data.
UPDATE monitors SET next_check_at=unixepoch()*1000+604800000
  WHERE next_check_at>unixepoch()*1000+604800000;

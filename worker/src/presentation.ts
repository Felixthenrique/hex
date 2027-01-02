import type { State } from './probe.ts';
import type { CheckRow, IncidentRow, MonitorRow } from './types.ts';

export const DAY = 86_400_000;

export const iso = (n: number | null) =>
  typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 8.64e15
    ? new Date(n).toISOString()
    : null;

export const abnormal = (s: State) => s === 'SLOW' || s === 'DOWN';

function effective(m: MonitorRow, now: number): State {
  if (!m.enabled) return 'PAUSED';
  if (
    m.last_checked_at === null ||
    now - m.last_checked_at > Math.max(3 * m.interval_seconds * 1000, 900_000)
  )
    return 'PENDING';
  return m.current_state;
}

export function monitor(m: MonitorRow, now: number) {
  return {
    id: m.id,
    name: m.name,
    url: m.url,
    host: m.host,
    intervalSeconds: m.interval_seconds,
    slowMs: m.slow_ms,
    enabled: !!m.enabled,
    publicVisible: !!m.public_visible,
    createdAt: iso(m.created_at),
    nextCheckAt: iso(m.next_check_at),
    state: effective(m, now),
    lastCheckedAt: iso(m.last_checked_at),
    latencyMs: m.last_latency_ms,
    httpStatus: m.last_http_status,
  };
}

export const check = (c: CheckRow) => ({
  checkedAt: iso(c.checked_at),
  state: c.state,
  latencyMs: c.latency_ms,
  httpStatus: c.http_status,
  reason: c.reason,
});

export const incident = (i: IncidentRow) => ({
  id: i.id,
  monitorId: i.monitor_id,
  monitorName: i.monitor_name,
  kind: i.kind,
  openedAt: iso(i.opened_at),
  resolvedAt: iso(i.resolved_at),
  resolution: i.resolution,
});

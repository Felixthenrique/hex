import type {
  CheckRow,
  CountRow,
  Env,
  IncidentRow,
  LocalPolicy,
  MonitorRow,
  SnapshotRow,
} from './types.ts';
import { ApiError, body, formatInput, json } from './http.ts';
import { abnormal, check, DAY, incident, iso, monitor } from './presentation.ts';
import { availability, target } from './probe.ts';
import type { CheckResult } from './probe.ts';
import { localPolicy } from './runtime.ts';
import { enqueueAlert } from './alerts.ts';
import type { Destination } from './alerts.ts';

export async function rows<T>(statement: D1PreparedStatement) {
  return (await statement.all<T>()).results;
}

export async function get(db: D1Database, id: string) {
  const m = await db.prepare('SELECT * FROM monitors WHERE id=?').bind(id).first<MonitorRow>();
  if (!m) throw new ApiError('Monitor não encontrado.', 404);
  return m;
}

export const snapshotCountsSql = `SELECT monitor_id,
    COUNT(*) AS total_checks,
    SUM(CASE WHEN state IN ('UP', 'SLOW') THEN 1 ELSE 0 END) AS up,
    SUM(CASE WHEN state = 'DOWN' THEN 1 ELSE 0 END) AS down,
    COALESCE(SUM(CASE WHEN state IN ('UP', 'SLOW') THEN latency_ms ELSE 0 END), 0) AS total_latency,
    SUM(CASE WHEN state IN ('UP', 'SLOW') AND latency_ms IS NOT NULL THEN 1 ELSE 0 END) AS latency_count
  FROM checks INDEXED BY checks_time_idx
  WHERE checked_at >= ?
  GROUP BY monitor_id`;

export const snapshotHistorySql = `SELECT c.*
  FROM monitors m
  JOIN checks c ON c.id IN (
    SELECT id FROM checks
    WHERE monitor_id = m.id AND checked_at >= ?
    ORDER BY checked_at DESC, id DESC
    LIMIT 42
  )
  ORDER BY c.checked_at, c.id`;

export async function snapshots(db: D1Database) {
  const now = Date.now();
  const queries = await db.batch([
    db.prepare('SELECT * FROM monitors ORDER BY created_at,id'),
    db.prepare(snapshotCountsSql).bind(now - DAY),
    db.prepare(snapshotHistorySql).bind(now - DAY),
    db.prepare(
      'SELECT i.*,m.name AS monitor_name FROM incidents i JOIN monitors m ON m.id=i.monitor_id ORDER BY i.opened_at DESC LIMIT 100',
    ),
  ]);
  const monitorRows = queries[0].results as MonitorRow[];
  const counts = queries[1].results as CountRow[];
  const checkRows = queries[2].results as CheckRow[];
  const incidentRows = queries[3].results as IncidentRow[];
  const countsByMonitor = new Map(counts.map((c) => [c.monitor_id, c]));
  const summaries = monitorRows.map((row) => {
    const counts = countsByMonitor.get(row.id);
    const up = counts?.up ?? 0;
    const down = counts?.down ?? 0;
    return {
      monitor: monitor(row, now),
      checks: checkRows.filter((x) => x.monitor_id === row.id).map(check),
      uptime: availability(up, down),
      measuredChecks: up + down,
      totalChecks: counts?.total_checks ?? 0,
    };
  });
  const up = counts.reduce((sum, count) => sum + count.up, 0);
  const down = counts.reduce((sum, count) => sum + count.down, 0);
  const latencyCount = counts.reduce((sum, count) => sum + count.latency_count, 0);
  const online = summaries.filter((s) => s.monitor.state === 'UP').length;
  const slow = summaries.filter((s) => s.monitor.state === 'SLOW').length;
  const offline = summaries.filter((s) => s.monitor.state === 'DOWN').length;
  const overview = {
    monitors: summaries,
    incidents: incidentRows.slice(0, 20).map(incident),
    total: monitorRows.length,
    totalChecks: counts.reduce((a, c) => a + c.total_checks, 0),
    online,
    slow,
    down: offline,
    unknown: monitorRows.length - online - slow - offline,
    uptime: availability(up, down),
    averageLatency: latencyCount
      ? counts.reduce((a, c) => a + c.total_latency, 0) / latencyCount
      : null,
    asOf: iso(now),
  };
  const visible = new Set(monitorRows.filter((m) => m.public_visible).map((m) => m.id));
  const status = {
    monitors: summaries
      .filter((s) => visible.has(s.monitor.id))
      .map((s) => ({
        monitorId: s.monitor.id,
        name: s.monitor.name,
        state: s.monitor.state,
        lastCheckedAt: s.monitor.lastCheckedAt,
        uptime: s.uptime,
        measuredChecks: s.measuredChecks,
        totalChecks: s.totalChecks,
        checks: s.checks.map((c) => ({ checkedAt: c.checkedAt, state: c.state })),
      })),
    incidents: incidentRows
      .filter((i) => visible.has(i.monitor_id))
      .slice(0, 30)
      .map((i) => ({
        monitorId: i.monitor_id,
        monitorName: i.monitor_name,
        kind: i.kind,
        openedAt: iso(i.opened_at),
        resolvedAt: iso(i.resolved_at),
      })),
    asOf: iso(now),
  };
  const save = db.prepare(
    'INSERT INTO snapshots(name,generated_at,payload) VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET generated_at=excluded.generated_at,payload=excluded.payload WHERE snapshots.generated_at<=excluded.generated_at',
  );
  await db.batch([
    save.bind('overview', now, JSON.stringify(overview)),
    save.bind('status', now, JSON.stringify(status)),
  ]);
}

export async function snapshot(db: D1Database, name: 'overview' | 'status') {
  let s = await db
    .prepare('SELECT generated_at,payload FROM snapshots WHERE name=?')
    .bind(name)
    .first<SnapshotRow>();
  if (!s) {
    await snapshots(db);
    s = await db
      .prepare('SELECT generated_at,payload FROM snapshots WHERE name=?')
      .bind(name)
      .first<SnapshotRow>();
  }
  if (!s) throw new Error('Snapshot unavailable');
  const data = JSON.parse(s.payload);
  // A dead scheduler is not an availability success. Keep the last measured history, not stale green states.
  if (Date.now() - s.generated_at > 900_000) {
    if (name === 'overview') {
      for (const x of data.monitors) {
        if (x.monitor.enabled) x.monitor.state = 'PENDING';
      }
      data.online = 0;
      data.slow = 0;
      data.down = 0;
      data.unknown = data.total;
    } else for (const m of data.monitors) if (m.state !== 'PAUSED') m.state = 'PENDING';
  }
  return data;
}

export async function detail(db: D1Database, id: string, policy?: LocalPolicy) {
  const m = await get(db, id),
    now = Date.now();
  const res = await db.batch([
    db
      .prepare(
        "SELECT COUNT(*) AS total_checks,SUM(CASE WHEN state IN ('UP','SLOW') THEN 1 ELSE 0 END) up,SUM(CASE WHEN state='DOWN' THEN 1 ELSE 0 END) down FROM checks WHERE monitor_id=? AND checked_at>=?",
      )
      .bind(id, now - DAY),
    db
      .prepare(
        'SELECT * FROM (SELECT * FROM checks WHERE monitor_id=? AND checked_at>=? ORDER BY checked_at DESC,id DESC LIMIT 240) ORDER BY checked_at,id',
      )
      .bind(id, now - DAY),
    db
      .prepare(
        'SELECT i.*,m.name AS monitor_name FROM incidents i JOIN monitors m ON m.id=i.monitor_id WHERE i.monitor_id=? ORDER BY i.opened_at DESC LIMIT 50',
      )
      .bind(id),
  ]);
  const c = res[0].results[0] as { up: number | null; down: number | null; total_checks: number };
  const up = c.up ?? 0,
    down = c.down ?? 0;
  const history = (res[1].results as CheckRow[]).map(check);
  return {
    summary: {
      monitor: monitor(m, now),
      checks: history.slice(-42),
      uptime: availability(up, down),
      measuredChecks: up + down,
      totalChecks: c.total_checks,
    },
    history,
    incidents: (res[2].results as IncidentRow[]).map(incident),
    ...(policy ? { verification: await policy.verification(id) } : {}),
  };
}

export async function create(env: Env, req: Request) {
  const f = formatInput(await body(req));
  let registration: { url: URL; metadata?: (id: string) => D1PreparedStatement };
  const policy = localPolicy(env);
  try {
    registration = policy
      ? await policy.prepare(f.url)
      : { url: target(f.url, env.HEX_ALLOWED_HOSTS) };
  } catch (e) {
    throw new ApiError((e as Error).message);
  }
  const { url, metadata } = registration,
    id = crypto.randomUUID(),
    now = Date.now();
  try {
    const insert = env.DB.prepare(
      'INSERT INTO monitors(id,name,url,host,interval_seconds,slow_ms,public_visible,created_at,next_check_at) SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM monitors)<10 RETURNING id',
    ).bind(id, f.name, url.toString(), url.hostname, f.interval, f.slow, f.pub, now, now);
    const inserted = metadata
      ? (await env.DB.batch([insert, metadata(id)]))[0].results[0]
      : await insert.first<{ id: string }>();
    if (!inserted) throw new ApiError('Limite de 10 monitores nesta versão.');
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (String(e).includes('UNIQUE constraint failed'))
      throw new ApiError('Já existe um monitor para esse domínio.', 409);
    throw e;
  }
  await snapshots(env.DB);
  return json(monitor(await get(env.DB, id), Date.now()), 201);
}

export async function update(env: Env, id: string, req: Request) {
  const f = formatInput(await body(req));
  if (typeof f.enabled !== 'boolean') throw new ApiError('Estado inválido.');
  const value = Number(f.enabled),
    now = Date.now();
  await get(env.DB, id);
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE monitors SET name=?,interval_seconds=?,slow_ms=?,enabled=?,public_visible=?,revision=revision+1,lease_token=NULL,current_state=CASE WHEN ?=0 THEN 'PAUSED' WHEN enabled=0 THEN 'PENDING' ELSE current_state END WHERE id=?",
    ).bind(f.name, f.interval, f.slow, value, f.pub, value, id),
    env.DB.prepare(
      "UPDATE incidents SET resolved_at=?,resolution='PAUSED' WHERE monitor_id=? AND resolved_at IS NULL AND ?=0",
    ).bind(now, id, value),
  ]);
  await snapshots(env.DB);
  return json(monitor(await get(env.DB, id), now));
}

export async function record(
  db: D1Database,
  m: MonitorRow,
  result: CheckResult,
  lease: string,
  destination: Destination | null,
) {
  const now = Date.now();
  const guard = 'id=? AND enabled=1 AND revision=? AND lease_token=?';
  const g = [m.id, m.revision, lease];
  const statements = [
    db
      .prepare(
        'INSERT INTO checks(monitor_id,checked_at,state,latency_ms,http_status,reason) SELECT id,?,?,?,?,? FROM monitors WHERE ' +
          guard,
      )
      .bind(now, result.state, result.latencyMs, result.httpStatus, result.reason, ...g),
  ];
  if (result.state === 'UP') {
    if (destination)
      statements.push(enqueueAlert(db, destination, 'RECOVERED', m.id, m.revision, lease, now));
    statements.push(
      db
        .prepare(
          "UPDATE incidents SET resolved_at=?,resolution='RECOVERED' WHERE monitor_id=? AND resolved_at IS NULL AND EXISTS(SELECT 1 FROM monitors WHERE " +
            guard +
            ')',
        )
        .bind(now, m.id, ...g),
    );
  } else if (abnormal(result.state) && abnormal(m.current_state)) {
    const incidentId = crypto.randomUUID();
    statements.push(
      db
        .prepare(
          'INSERT OR IGNORE INTO incidents(id,monitor_id,kind,opened_at) SELECT ?,id,?,? FROM monitors WHERE ' +
            guard,
        )
        .bind(incidentId, result.state, now, ...g),
    );
    if (destination)
      statements.push(
        enqueueAlert(db, destination, 'OPENED', m.id, m.revision, lease, now, incidentId),
      );
  }
  statements.push(
    db
      .prepare(
        'UPDATE monitors SET current_state=?,last_checked_at=?,last_latency_ms=?,last_http_status=?,next_check_at=MAX(next_check_at,?),lease_token=NULL WHERE ' +
          guard,
      )
      .bind(result.state, now, result.latencyMs, result.httpStatus, result.retryAt ?? 0, ...g),
  );
  await db.batch(statements);
}

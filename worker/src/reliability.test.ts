import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from './index.ts';
import { snapshotCountsSql, snapshotHistorySql } from './repository.ts';
import { classify } from './probe.ts';

test('malformed HTTP status and extreme Retry-After cannot poison stored timestamps', () => {
  const now = Date.UTC(2027, 0, 1),
    week = 7 * 86_400_000;
  for (const value of ['99999999999999999999', '9'.repeat(400), 'Fri, 31 Dec 9999 23:59:59 GMT']) {
    const result = classify(429, 20, 1000, value, now);
    assert.equal(result.retryAt, now + week);
    assert.doesNotThrow(() => new Date(result.retryAt!).toISOString());
  }
  assert.equal(classify(429, 20, 1000, '0', now).retryAt, now + 300_000);
  assert.equal(classify(429, 20, 1000, 'garbage', now).retryAt, now + 900_000);
  for (const status of [0, 999, NaN, 200.5]) {
    const result = classify(status, 20, 1000, null, now);
    assert.equal(result.state, 'DOWN');
    assert.equal(result.httpStatus, null);
  }
});

test('snapshot queries preserve exact 24h counts, newest 42 per monitor, and bounded indexed plan', () => {
  const db = new DatabaseSync(':memory:');
  try {
    for (const name of [
      '0001_monitoring.sql',
      '0002_discord_alerts.sql',
      '0003_monitoring_indexes.sql',
    ])
      db.exec(readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8'));
    const now = Date.UTC(2027, 0, 1),
      cutoff = now - 86_400_000;
    const monitor = db.prepare(
      'INSERT INTO monitors(id,name,url,host,interval_seconds,slow_ms,created_at,next_check_at) VALUES(?,?,?,?,300,1000,?,?)',
    );
    const check = db.prepare(
      'INSERT INTO checks(monitor_id,checked_at,state,latency_ms,http_status,reason) VALUES(?,?,?,?,?,?)',
    );
    db.exec('BEGIN');
    for (let m = 0; m < 10; m++) {
      monitor.run(
        String(m),
        'Monitor ' + m,
        'https://m' + m + '.example.com/',
        'm' + m + '.example.com',
        now,
        now,
      );
      for (let i = 0; i < 30 * 288; i++) {
        const state =
          i % 13 === 0 ? 'DOWN' : i % 11 === 0 ? 'SLOW' : i % 7 === 0 ? 'BLOCKED' : 'UP';
        check.run(
          String(m),
          now - i * 300_000,
          state,
          state === 'BLOCKED' ? null : (i % 400) + 20,
          state === 'DOWN' ? 503 : state === 'BLOCKED' ? null : 200,
          'fixture',
        );
      }
      check.run(String(m), now, 'UP', 42, 200, 'equal timestamp');
    }
    db.exec('COMMIT');
    const referenceCounts = snapshotCountsSql.replace(' INDEXED BY checks_time_idx', '');
    assert.deepEqual(
      db
        .prepare(snapshotCountsSql)
        .all(cutoff)
        .sort((a, b) => String(a.monitor_id).localeCompare(String(b.monitor_id))),
      db
        .prepare(referenceCounts)
        .all(cutoff)
        .sort((a, b) => String(a.monitor_id).localeCompare(String(b.monitor_id))),
    );
    const previous = db
      .prepare(
        'SELECT * FROM (SELECT c.*,ROW_NUMBER() OVER(PARTITION BY monitor_id ORDER BY checked_at DESC,id DESC) AS rn FROM checks c WHERE checked_at>=?) WHERE rn<=42 ORDER BY checked_at,id',
      )
      .all(cutoff)
      .map(({ rn, ...row }) => row);
    const current = db.prepare(snapshotHistorySql).all(cutoff);
    assert.equal(current.length, 420);
    assert.deepEqual(
      current.map((row) => ({ ...row })),
      previous,
    );
    const countPlan = db
      .prepare('EXPLAIN QUERY PLAN ' + snapshotCountsSql)
      .all(cutoff)
      .map((x) => String(x.detail))
      .join(' ');
    const historyPlan = db
      .prepare('EXPLAIN QUERY PLAN ' + snapshotHistorySql)
      .all(cutoff)
      .map((x) => String(x.detail))
      .join(' ');
    assert.match(countPlan, /SEARCH checks USING INDEX checks_time_idx/);
    assert.match(historyPlan, /SEARCH checks USING COVERING INDEX checks_monitor_time_idx/);
    assert.match(historyPlan, /monitor_id=\? AND checked_at>\?/);
  } finally {
    db.close();
  }
});

test('authenticated request body limit counts bytes and rejects oversized streamed JSON', async () => {
  const env = {
    HEX_DEVELOPMENT: '1',
    HEX_ORIGIN: 'http://127.0.0.1',
    HEX_ALLOWED_HOSTS: 'example.com',
    DB: {} as D1Database,
    ASSETS: {} as Fetcher,
  };
  const req = new Request('http://127.0.0.1/api/monitors', {
    method: 'POST',
    headers: { 'X-Hex-Client': 'local', 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'é'.repeat(2600) }),
  });
  const res = await worker.fetch(req, env);
  assert.equal(res.status, 413);
  assert.equal(res.headers.get('X-Frame-Options'), 'DENY');
});

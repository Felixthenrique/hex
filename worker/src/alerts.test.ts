import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { discordDestination, dispatchAlerts, cleanAlerts, enqueueAlert } from './alerts.ts';
import worker from './index.ts';
import { runChecks } from './scheduler.ts';

// DatabaseSync executes the same SQLite migration + D1 SQL in memory. The
// transaction boundary mirrors D1 batch() and no test creates a disk database.
type Value = string | number | bigint | null;
class Statement {
  db: DatabaseSync;
  sql: string;
  values: Value[];
  constructor(db: DatabaseSync, sql: string, values: Value[] = []) {
    this.db = db;
    this.sql = sql;
    this.values = values;
  }
  bind(...values: Value[]) {
    return new Statement(this.db, this.sql, values);
  }
  async all() {
    return { results: this.db.prepare(this.sql).all(...this.values) };
  }
  async first() {
    return this.db.prepare(this.sql).get(...this.values) ?? null;
  }
  async run() {
    const result = this.db.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes) } };
  }
}
function fixture() {
  const sql = new DatabaseSync(':memory:');
  for (const migration of ['0001_monitoring.sql', '0002_discord_alerts.sql'])
    sql.exec(readFileSync(new URL('../migrations/' + migration, import.meta.url), 'utf8'));
  sql
    .prepare(
      'INSERT INTO monitors(id,name,url,host,interval_seconds,slow_ms,public_visible,created_at,next_check_at) VALUES(?,?,?,?,?,?,?,?,?)',
    )
    .run(
      '10000000-0000-4000-8000-000000000001',
      'Example',
      'https://example.com/',
      'example.com',
      300,
      1000,
      1,
      Date.now(),
      0,
    );
  const db = {
    prepare: (s: string) => new Statement(sql, s),
    async batch(statements: Statement[]) {
      sql.exec('BEGIN');
      try {
        const results = statements.map((s) => ({ results: sql.prepare(s.sql).all(...s.values) }));
        sql.exec('COMMIT');
        return results;
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    },
  } as unknown as D1Database;
  const list = () => sql.prepare('SELECT * FROM alert_outbox ORDER BY occurred_at,event').all();
  const count = () => Number(sql.prepare('SELECT count(*) AS n FROM alert_outbox').get()?.n);
  const monitor = sql.prepare('SELECT id FROM monitors ORDER BY id LIMIT 1').get()!.id as string;
  sql.prepare('UPDATE monitors SET enabled=0 WHERE id<>?').run(monitor);
  const forceDue = () => sql.prepare('UPDATE monitors SET next_check_at=0 WHERE id=?').run(monitor);
  return { sql, db, list, count, monitor, forceDue, close: () => sql.close() };
}
const fake = 'https://discord.com/api/webhooks/123456789012345678/' + 'x'.repeat(68);
const recipient = await discordDestination(fake);
assert.ok(recipient);
const destination = recipient;
const env = (db: D1Database, secret?: string) => ({
  DB: db,
  ASSETS: {} as Fetcher,
  HEX_ALLOWED_HOSTS: 'example.com,example.org',
  HEX_ORIGIN: 'https://hex.example.com',
  HEX_DEVELOPMENT: '1',
  HEX_DISCORD_WEBHOOK: secret,
});
function queue(
  f: ReturnType<typeof fixture>,
  event: 'OPENED' | 'RECOVERED' = 'OPENED',
  overrides: { at?: number; name?: string; incidentId?: string } = {},
) {
  const at = overrides.at ?? Date.now(),
    incidentId = overrides.incidentId ?? crypto.randomUUID(),
    lease = crypto.randomUUID();
  f.sql
    .prepare('UPDATE monitors SET lease_token=?,name=? WHERE id=?')
    .run(lease, overrides.name ?? 'Portfólio', f.monitor);
  const exists = f.sql.prepare('SELECT id FROM incidents WHERE id=?').get(incidentId);
  if (!exists) {
    f.sql
      .prepare(
        "UPDATE incidents SET resolved_at=?,resolution='RECOVERED' WHERE monitor_id=? AND resolved_at IS NULL",
      )
      .run(at, f.monitor);
    f.sql
      .prepare('INSERT INTO incidents(id,monitor_id,kind,opened_at) VALUES(?,?,?,?)')
      .run(incidentId, f.monitor, 'DOWN', at);
  }
  return enqueueAlert(f.db, destination, event, f.monitor, 0, lease, at, incidentId).run();
}
test('webhook requires canonical official HTTPS and hides the credential from D1', async () => {
  assert.ok(destination.url.endsWith('?wait=true'));
  assert.match(destination.fingerprint, /^[a-f0-9]{64}$/);
  assert.equal((await discordDestination(fake, 'http://127.0.0.1:15221'))?.brandOrigin, undefined);
  assert.equal(
    (await discordDestination(fake, 'https://hex.example.com/'))?.brandOrigin,
    'https://hex.example.com',
  );
  assert.equal(
    (await discordDestination(fake, 'https://hex.example.com/'))?.fingerprint,
    destination.fingerprint,
  );
  for (const invalid of [
    undefined,
    fake + '?x=1',
    fake + '#x',
    fake.replace('https:', 'http:'),
    fake.replace('discord.com', 'discord.com.evil.test'),
    fake.replace('discord.com', 'discord.com:443'),
    fake.replace('discord.com', 'discord.com@evil.test'),
    fake.replace('/api/', '/api/v10/'),
    fake.replace('discord.com', 'DISCORD.COM'),
    fake + '/',
    fake + '\n',
  ])
    assert.equal(await discordDestination(invalid), null);
  assert.notEqual(
    (await discordDestination(fake.replace(/x+$/, 'y'.repeat(68))))?.fingerprint,
    destination.fingerprint,
  );
});
test('real scheduler queues only confirmed opening and recovery; no retroactive, duplicate, or paused event', async () => {
  const f = fixture();
  try {
    let status = 503;
    const sent: {
      embeds: {
        title: string;
        color: number;
        url?: string;
        thumbnail?: { url: string };
        fields: { name: string; value: string }[];
      }[];
    }[] = [];
    const fetcher = async (url: unknown, opts?: RequestInit) => {
      if (String(url).startsWith('https://discord.com/')) {
        assert.equal(url, destination.url);
        assert.equal(opts?.redirect, 'manual');
        assert.equal(opts?.method, 'POST');
        const payload = JSON.parse(String(opts?.body));
        assert.deepEqual(payload.allowed_mentions, { parse: [] });
        sent.push(payload);
        return new Response(null, { status: 200 });
      }
      assert.equal(opts?.method, 'HEAD');
      return new Response(null, { status });
    };
    const cron = async () => {
      f.forceDue();
      await runChecks(env(f.db, fake), Date.now(), fetcher as typeof fetch);
    };
    await cron();
    assert.equal(f.count(), 0);
    await cron();
    assert.equal(f.count(), 1);
    assert.equal(sent.length, 1);
    const openedEmbed = sent[0].embeds[0];
    assert.equal(openedEmbed.title, '🔴 Serviço indisponível');
    assert.equal(openedEmbed.color, 0xf43e49);
    assert.equal(openedEmbed.thumbnail?.url, 'https://hex.example.com/brand/discord-offline.png');
    assert.equal(openedEmbed.url, 'https://hex.example.com/#/status');
    assert.ok(!JSON.stringify(openedEmbed).includes('https://example.com/'));
    assert.equal(f.list()[0].status, 'SENT');
    await cron();
    assert.equal(f.count(), 1);
    assert.equal(sent.length, 1);
    status = 200;
    await cron();
    assert.equal(f.count(), 2);
    assert.equal(sent.length, 2);
    const recoveredEmbed = sent[1].embeds[0];
    assert.equal(recoveredEmbed.title, '🟢 Serviço recuperado');
    assert.equal(recoveredEmbed.color, 0x6edca3);
    assert.equal(recoveredEmbed.thumbnail?.url, 'https://hex.example.com/brand/discord-online.png');
    assert.ok(
      recoveredEmbed.fields.some(
        (field: { name: string }) => field.name === 'Duração do incidente',
      ),
    );
    await cron();
    assert.equal(f.count(), 2);
    assert.equal(sent.length, 2);
    assert.deepEqual(new Set(f.list().map((r) => r.event)), new Set(['OPENED', 'RECOVERED']));
    assert.ok(!JSON.stringify(f.list()).includes(fake));
    const response = await worker.fetch(
      new Request('http://127.0.0.1/api/status'),
      env(f.db, fake),
    );
    assert.ok(!JSON.stringify(await response.json()).includes('alert_outbox'));
    // Open another incident, then pause through the owner API: no false recovery.
    status = 503;
    await cron();
    await cron();
    assert.equal(f.count(), 3);
    const result = await worker.fetch(
      new Request('http://127.0.0.1/api/monitors/' + f.monitor, {
        method: 'PATCH',
        headers: { 'X-Hex-Client': 'local', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Portfólio',
          intervalSeconds: 300,
          slowMs: 1000,
          publicVisible: true,
          enabled: false,
        }),
      }),
      env(f.db, fake),
    );
    assert.equal(result.status, 200);
    assert.equal(f.count(), 3);
  } finally {
    f.close();
  }
});
test('optional secret disables enqueueing and unrelated host responses cannot send', async () => {
  const f = fixture();
  try {
    const fetcher = async (_url: unknown, options?: RequestInit) => {
      assert.equal(options?.method, 'HEAD');
      return new Response(null, { status: 503 });
    };
    for (let i = 0; i < 3; i++) {
      f.forceDue();
      await runChecks(env(f.db), Date.now(), fetcher as typeof fetch);
    }
    assert.equal(f.count(), 0);
    assert.ok(f.sql.prepare('SELECT id FROM incidents WHERE resolved_at IS NULL').get());
  } finally {
    f.close();
  }
});
test('overlapping dispatch claims send one alert; repeated enqueue is idempotent', async () => {
  const f = fixture();
  try {
    const incidentId = crypto.randomUUID();
    await queue(f, 'OPENED', { incidentId, name: '@everyone **teste**' });
    await queue(f, 'OPENED', { incidentId });
    assert.equal(f.count(), 1);
    let sent = 0;
    const fetcher = async (url: unknown, opts?: RequestInit) => {
      sent++;
      assert.equal(url, destination.url);
      const body = JSON.parse(String(opts?.body));
      assert.deepEqual(body.allowed_mentions, { parse: [] });
      assert.equal(body.embeds[0].fields[0].value, '@everyone \\*\\*teste\\*\\*');
      return new Response(null, { status: 200 });
    };
    await Promise.all([
      dispatchAlerts(f.db, destination, fetcher as typeof fetch),
      dispatchAlerts(f.db, destination, fetcher as typeof fetch),
    ]);
    assert.equal(sent, 1);
    assert.equal(f.list()[0].status, 'SENT');
    assert.equal(f.list()[0].attempts, 1);
  } finally {
    f.close();
  }
});
test('429: retry-after and persistent destination cooldown, then opening before recovery', async () => {
  const f = fixture();
  try {
    let now = Date.now();
    const incidentId = crypto.randomUUID();
    await queue(f, 'OPENED', { incidentId, at: now });
    await queue(f, 'RECOVERED', { incidentId, at: now + 1 });
    let calls = 0;
    const fetcher = async (_url: unknown, _opts?: RequestInit) =>
      new Response(null, {
        status: ++calls === 1 ? 429 : 200,
        headers: { 'Retry-After': '600.5' },
      });
    await dispatchAlerts(f.db, destination, fetcher as typeof fetch, () => now);
    assert.equal(calls, 1);
    assert.equal(f.list()[0].status, 'PENDING');
    assert.ok(Number(f.list()[0].next_attempt_at) >= now + 600500);
    now += 300_000;
    await dispatchAlerts(f.db, destination, fetcher as typeof fetch, () => now);
    assert.equal(calls, 1);
    now += 301_000;
    await dispatchAlerts(f.db, destination, fetcher as typeof fetch, () => now);
    assert.equal(calls, 3);
    assert.equal(
      f.list().every((r) => r.status === 'SENT'),
      true,
    );
  } finally {
    f.close();
  }
});
test('network/5xx/expired claims are uncertain, redirects rejected, all never replayed', async () => {
  for (const [code, expected] of [
    [503, 'UNCERTAIN'],
    [302, 'FAILED'],
    [401, 'FAILED'],
    [0, 'UNCERTAIN'],
  ] as const) {
    const f = fixture();
    try {
      await queue(f);
      let calls = 0;
      const fetcher = async (_url: unknown, opts?: RequestInit) => {
        calls++;
        assert.equal(opts?.redirect, 'manual');
        if (!code) throw Error('never log me');
        return new Response(null, {
          status: code,
          headers: { Location: 'https://example.invalid/' },
        });
      };
      await dispatchAlerts(f.db, destination, fetcher as typeof fetch);
      await dispatchAlerts(f.db, destination, fetcher as typeof fetch);
      assert.equal(calls, 1);
      assert.equal(f.list()[0].status, expected);
    } finally {
      f.close();
    }
  }
  const f = fixture();
  try {
    await queue(f);
    f.sql
      .prepare(
        "UPDATE alert_outbox SET status='SENDING',lease_token='expired',lease_until=0,attempts=1",
      )
      .run();
    await cleanAlerts(f.db, Date.now());
    assert.equal(f.list()[0].status, 'UNCERTAIN');
    await dispatchAlerts(f.db, destination, (async () => {
      throw Error('should not send');
    }) as typeof fetch);
    assert.equal(f.list()[0].attempts, 1);
  } finally {
    f.close();
  }
});
test('replacement secret cannot dispatch previously queued records; expiration and retry cap', async () => {
  const f = fixture();
  try {
    const now = Date.now();
    await queue(f, 'OPENED', { at: now - 1000 });
    const changed = await discordDestination(fake.replace(/x+$/, 'y'.repeat(68)));
    assert.ok(changed);
    await dispatchAlerts(
      f.db,
      changed,
      (async () => {
        throw Error('should not send');
      }) as typeof fetch,
      () => now,
    );
    assert.equal(f.list()[0].attempts, 0);
    f.sql.prepare('UPDATE alert_outbox SET attempts=5').run();
    await dispatchAlerts(
      f.db,
      destination,
      (async () =>
        new Response(null, { status: 429, headers: { 'Retry-After': '10' } })) as typeof fetch,
      () => now,
    );
    assert.equal(f.list()[0].attempts, 6);
    assert.equal(f.list()[0].status, 'FAILED');
    await cleanAlerts(f.db, now + 8 * 86400000);
    assert.equal(f.count(), 0);
  } finally {
    f.close();
  }
});

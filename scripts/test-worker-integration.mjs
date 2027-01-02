import assert from 'node:assert/strict';
const base = process.env.HEX_TEST_ORIGIN ?? 'http://127.0.0.1:15222';
if (base !== 'http://127.0.0.1:15222')
  throw Error('Integration tests are restricted to the isolated port 15222.');
const headers = { 'X-Hex-Client': 'local', 'Content-Type': 'application/json' };
const call = (p, opts = {}) =>
  fetch(base + p, { ...opts, headers: { ...headers, ...opts.headers } });
const j = async (p, opts = {}) => {
  const r = await call(p, opts);
  assert.ok(r.ok, await r.clone().text());
  return r.json();
};
assert.equal((await fetch(base + '/api/overview')).status, 401);
assert.equal((await j('/api/health')).runtime, 'cloudflare-worker');
const initial = await j('/api/overview');
assert.equal(initial.total, 1);
assert.equal(initial.monitors[0].monitor.name, 'Blocked fixture');
const create = async (name, url) =>
  j('/api/monitors', {
    method: 'POST',
    body: JSON.stringify({ name, url, intervalSeconds: 300, slowMs: 1000, publicVisible: true }),
  });
const nimbo = await create('Example service', 'https://example.com/'),
  other = await create('Example API', 'https://example.org/');
const form = {
  name: 'Test',
  url: 'https://127.0.0.1',
  intervalSeconds: 300,
  slowMs: 1000,
  publicVisible: true,
};
assert.equal(
  (await call('/api/monitors', { method: 'POST', body: JSON.stringify(form) })).status,
  400,
);
assert.equal(
  (
    await call('/api/monitors', {
      method: 'POST',
      headers: { Origin: 'https://untrusted.example' },
      body: JSON.stringify(form),
    })
  ).status,
  403,
);
assert.equal(
  (
    await call('/api/monitors', {
      method: 'POST',
      body: JSON.stringify({ ...form, url: 'https://example.com/' }),
    })
  ).status,
  409,
);
assert.equal(
  (
    await call('/api/monitors', {
      method: 'POST',
      body: JSON.stringify({ ...form, url: 'https://example.org/', intervalSeconds: 60 }),
    })
  ).status,
  400,
);
const update = {
  name: nimbo.name,
  intervalSeconds: nimbo.intervalSeconds,
  slowMs: nimbo.slowMs,
  enabled: false,
  publicVisible: false,
};
try {
  const paused = await j('/api/monitors/' + nimbo.id, {
    method: 'PATCH',
    body: JSON.stringify(update),
  });
  assert.equal(paused.state, 'PAUSED');
  const publicData = await j('/api/status');
  assert.ok(!publicData.monitors.some((m) => m.name === 'Example service'));
  for (const m of publicData.monitors) {
    assert.ok(!('url' in m));
    assert.ok(!('monitorId' in m));
  }
} finally {
  await j('/api/monitors/' + nimbo.id, {
    method: 'PATCH',
    body: JSON.stringify({ ...update, enabled: nimbo.enabled, publicVisible: nimbo.publicVisible }),
  });
}
assert.equal((await j('/api/monitors/' + nimbo.id)).summary.monitor.name, 'Example service');
assert.ok((await j('/api/status')).monitors.find((m) => m.name === 'Example service'));
const schedule = () =>
  fetch(base + '/cdn-cgi/local/explorer/api/local/scheduled?worker=hex-monitor-integration', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cron: '*/5 * * * *', scheduled_time: Date.now() }),
  });
// Pause approved domains so the isolated D1 cron only records the blocked
// fixture (no real outbound requests). Unit tests simulate successful probes.
for (const m of [nimbo, other])
  await j('/api/monitors/' + m.id, {
    method: 'PATCH',
    body: JSON.stringify({
      name: m.name,
      intervalSeconds: m.intervalSeconds,
      slowMs: m.slowMs,
      enabled: false,
      publicVisible: m.publicVisible,
    }),
  });
const before = await j('/api/overview');
const first = await schedule();
assert.ok(first.ok);
assert.equal((await first.json()).result.outcome, 'ok');
const a = await j('/api/overview');
if (
  before.monitors.some((x) => x.monitor.enabled && Date.parse(x.monitor.nextCheckAt) <= Date.now())
)
  assert.ok(a.totalChecks > before.totalChecks, 'cron must persist a due observation');
assert.equal(a.monitors.find((x) => x.monitor.name === 'Blocked fixture').monitor.state, 'BLOCKED');
const second = await schedule();
assert.ok(second.ok);
assert.equal((await second.json()).result.outcome, 'ok');
const b = await j('/api/overview');
assert.equal(
  b.totalChecks,
  a.totalChecks,
  'immediate repeated cron must not duplicate a due check',
);
console.log(
  'PASS D1 integration: owner-only API, origin protection, allowlist, duplicate prevention, interval validation, pause/resume, public privacy, detail, real cron and no duplicate checks.',
);

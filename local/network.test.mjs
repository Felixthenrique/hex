import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
  parseLocalUrl,
  classifyAddress,
  resolveTarget,
  requestPinned,
  verificationPath,
} from './network.mjs';
import { openLocalDatabase } from './database.mjs';
import { startLocalRuntime } from './server.mjs';
const record = (address) => ({ address, family: address.includes(':') ? 6 : 4 });
const headers = { 'X-Hex-Client': 'local', 'Content-Type': 'application/json' };
const post = (body) => ({ method: 'POST', headers, body: JSON.stringify(body) });
const form = (url) => ({
  name: 'Teste',
  url,
  intervalSeconds: 300,
  slowMs: 1000,
  publicVisible: true,
});

test('URLs: HTTPS only, no userinfo/params/fragments, reserved literals denied', () => {
  for (const url of [
    'https://example.com/health',
    'https://example.net:8443/ping',
    'https://192.168.0.25:8443/health',
    'https://server.local/',
    'https://[2606:4700::1111]/',
  ])
    assert.ok(parseLocalUrl(url));
  for (const url of [
    'http://example.com/',
    'file:///etc/passwd',
    'https://user:pw@example.com/',
    'https://@example.com/',
    'https://example.com/?',
    'https://example.com/#',
    'https://localhost/',
    'https://127.1/',
    'https://0x7f000001/',
    'https://2130706433/',
    'https://[::1]/',
    'https://[::ffff:127.0.0.1]/',
    'https://169.254.169.254/',
    'https://metadata.google.internal/',
    'https://168.63.129.16/',
    'https://100.100.100.200/',
    'https://example.com\\@evil.example/',
  ])
    assert.throws(() => parseLocalUrl(url), url);
});
test('address policy blocks special-purpose and mixed DNS for both families', async () => {
  for (const ip of [
    '0.0.0.0',
    '127.0.0.1',
    '169.254.170.2',
    '100.100.100.200',
    '192.0.0.192',
    '192.0.2.1',
    '192.88.99.1',
    '198.18.1.1',
    '198.51.100.2',
    '203.0.113.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:8.8.8.8',
    '64:ff9b::a00:1',
    'fc00::1',
    'fe80::1',
    'fe80::1%en0',
    'ff02::1',
    '2001::1',
    '2001:db8::1',
    '2002:c0a8:1::1',
    '3fff::1',
  ])
    assert.throws(() => classifyAddress(ip), ip);
  for (const ip of ['10.5.2.1', '172.16.1.1', '172.31.255.1', '192.168.1.10'])
    assert.equal(classifyAddress(ip).kind, 'private');
  for (const ip of ['8.8.8.8', '93.184.216.34', '2606:4700::1111'])
    assert.equal(classifyAddress(ip).kind, 'public');
  const url = parseLocalUrl('https://arbitrary.example/');
  for (const values of [
    ['8.8.8.8', '10.1.2.3'],
    ['10.1.2.3', '169.254.169.254'],
    ['8.8.8.8', '127.0.0.1'],
    ['::ffff:10.1.2.3', '2606:4700::1111'],
  ])
    await assert.rejects(resolveTarget(url, async () => values.map(record)));
  const a = await resolveTarget(url, async () =>
    ['2606:4700:0:0:0:0:0:1111', '8.8.8.8', '8.8.8.8'].map(record),
  );
  const b = await resolveTarget(url, async () => ['8.8.8.8', '2606:4700::1111'].map(record));
  assert.equal(a.kind, 'public');
  assert.equal(a.key, b.key);
});
test('native HTTPS pins validated IP, checks TLS identity, exact verification path, never follows redirects', async () => {
  const url = parseLocalUrl('https://service.example:8443/');
  const resolved = await resolveTarget(url, async () => [
    record('8.8.8.8'),
    record('93.184.216.34'),
  ]);
  let calls = 0;
  const requester = (target, options, callback) => {
    calls++;
    assert.equal(target.origin, url.origin);
    assert.equal(options.agent, false);
    assert.equal(options.rejectUnauthorized, true);
    assert.equal(options.servername, 'service.example');
    assert.equal(options.method, 'HEAD');
    options.lookup('service.example', { all: true }, (error, addresses) => {
      assert.ifError(error);
      assert.deepEqual(addresses, [{ address: resolved.pin.address, family: 4 }]);
    });
    options.lookup('rebound.evil.example', {}, (error) => assert.ok(error));
    const req = new EventEmitter();
    req.destroy = () => {};
    req.end = () =>
      queueMicrotask(() => {
        const response = new EventEmitter();
        response.statusCode = 302;
        response.headers = { location: 'https://169.254.169.254/' };
        response.destroy = () => {};
        callback(response);
      });
    return req;
  };
  assert.equal((await requestPinned(url, resolved, 'HEAD', requester)).status, 302);
  assert.equal(calls, 1);
  assert.throws(() =>
    requestPinned(new URL('https://service.example/admin'), resolved, 'GET', requester),
  );
});
test('dynamic local UI API: arbitrary public DNS, LAN proof before HEAD, wrong proof, DNS pin/change and expiry', async () => {
  const db = openLocalDatabase(':memory:');
  let now = Date.now(),
    dns = {
      'public.example': [record('8.8.8.8')],
      'private.example': [record('192.168.1.20'), record('192.168.1.21')],
      'mixed.example': [record('93.184.216.34'), record('10.0.0.2')],
    },
    expectedBody = 'wrong';
  const traffic = [];
  const runtime = await startLocalRuntime({
    db,
    port: 0,
    schedule: false,
    clock: () => now,
    resolver: async (hostname) => {
      if (!dns[hostname]) throw Error('No DNS');
      return dns[hostname];
    },
    transport: async (url, resolved, method) => {
      traffic.push({ url: url.href, key: resolved.key, method });
      return { status: 200, retryAfter: null, body: expectedBody };
    },
  });
  const call = (path, options) => fetch(runtime.url + '/api' + path, options);
  const read = async (p) => {
    const r = await call(p, { headers });
    assert.equal(r.status, 200);
    return r.json();
  };
  const force = async (id) => {
    await db.prepare('UPDATE monitors SET next_check_at=0 WHERE id=?').bind(id).run();
  };
  try {
    assert.equal((await read('/overview')).total, 0);
    const createPub = await call('/monitors', post(form('https://public.example/health')));
    assert.equal(createPub.status, 201);
    const pub = await createPub.json();
    const createPriv = await call('/monitors', post(form('https://private.example:8443/health')));
    assert.equal(createPriv.status, 201);
    const priv = await createPriv.json();
    assert.equal((await call('/monitors', post(form('https://mixed.example/')))).status, 400);
    assert.equal((await call('/monitors', post(form('https://169.254.169.254/')))).status, 400);
    assert.equal(traffic.length, 0, 'registration is DNS only');
    const detail = () => read('/monitors/' + priv.id),
      verify = () => call('/monitors/' + priv.id + '/verify', post({}));
    const challenge = (await detail()).verification;
    assert.equal(challenge.required, true);
    assert.equal(challenge.verified, false);
    assert.equal(challenge.challenge.length, 43);
    assert.match(challenge.challenge, /^[A-Za-z0-9_-]+$/);
    assert.equal(challenge.verificationUrl, 'https://private.example:8443' + verificationPath);
    assert.equal((await call('/monitors/' + priv.id + '/verify', { method: 'POST' })).status, 401);
    assert.ok(!JSON.stringify(await (await call('/status')).json()).includes(challenge.challenge));
    await runtime.tick();
    assert.deepEqual(
      traffic.map((x) => x.url),
      ['https://public.example/health'],
    );
    assert.equal((await detail()).summary.measuredChecks, 0);
    assert.equal((await detail()).summary.monitor.state, 'BLOCKED');
    assert.equal((await verify()).status, 400);
    assert.equal(traffic.at(-1).url, challenge.verificationUrl);
    assert.equal(traffic.at(-1).method, 'GET');
    assert.equal((await detail()).verification.verified, false);
    expectedBody = challenge.challenge + '\n';
    assert.equal((await verify()).status, 200);
    assert.equal((await detail()).verification.verified, true);
    await runtime.tick();
    assert.equal(traffic.at(-1).method, 'HEAD');
    assert.equal(traffic.at(-1).url, 'https://private.example:8443/health');
    assert.equal((await detail()).summary.measuredChecks, 1);
    const before = traffic.length;
    dns['private.example'] = [record('192.168.1.22')];
    await force(priv.id);
    await runtime.tick();
    assert.equal(traffic.length, before, 'changed private address must not be contacted');
    const replacement = (await detail()).verification;
    assert.equal(replacement.verified, false);
    assert.notEqual(replacement.challenge, challenge.challenge);
    // Stale old token is not accepted on new address.
    assert.equal((await verify()).status, 400);
    expectedBody = replacement.challenge;
    assert.equal((await verify()).status, 200);
    dns['public.example'] = [record('10.0.0.50')];
    await force(pub.id);
    const last = traffic.length;
    await runtime.tick();
    assert.equal(
      traffic.slice(last).some((x) => x.url.includes('public.example')),
      false,
      'public-to-private rebinding cannot reach private host',
    );
    assert.equal((await read('/monitors/' + pub.id)).verification.verified, false);
    dns['private.example'] = [record('169.254.169.254')];
    await force(priv.id);
    const blocked = traffic.length;
    await runtime.tick();
    assert.equal(traffic.length, blocked);
    assert.equal((await detail()).verification.verified, false);
    // Expired code is rotated and returned without a network request.
    dns['private.example'] = [record('192.168.1.22')];
    now += 31 * 60_000;
    const expired = traffic.length;
    assert.equal((await verify()).status, 409);
    assert.equal(traffic.length, expired);
    assert.notEqual((await detail()).verification.challenge, replacement.challenge);
  } finally {
    await runtime.close();
    db.close();
  }
});
test('LAN verification refuses DNS rebinding between GET and acceptance', async () => {
  const db = openLocalDatabase(':memory:');
  let address = '10.1.2.3',
    body = '';
  let getCount = 0;
  const runtime = await startLocalRuntime({
    db,
    port: 0,
    schedule: false,
    resolver: async () => [record(address)],
    transport: async (_url, _resolved, method) => {
      assert.equal(method, 'GET');
      getCount++;
      address = '10.1.2.4';
      return { status: 200, body };
    },
  });
  try {
    const r = await fetch(
      runtime.url + '/api/monitors',
      post(form('https://private.example/health')),
    );
    assert.equal(r.status, 201);
    const m = await r.json();
    const read = async () =>
      await (await fetch(runtime.url + '/api/monitors/' + m.id, { headers })).json();
    body = (await read()).verification.challenge;
    const result = await fetch(runtime.url + '/api/monitors/' + m.id + '/verify', post({}));
    assert.equal(result.status, 409);
    assert.equal(getCount, 1);
    assert.equal((await read()).verification.verified, false);
    assert.notEqual((await read()).verification.challenge, body);
  } finally {
    await runtime.close();
    db.close();
  }
});

test('public probes can fall back to another validated IP', async () => {
  const db = openLocalDatabase(':memory:');
  const attempts = [];
  const runtime = await startLocalRuntime({
    db,
    port: 0,
    schedule: false,
    resolver: async () => [record('8.8.8.8'), record('93.184.216.34')],
    transport: async (_url, resolved, method) => {
      assert.equal(method, 'HEAD');
      attempts.push(resolved.pin.address);
      if (attempts.length === 1) throw Error('network failure');
      return { status: 200, retryAfter: null };
    },
  });
  try {
    const r = await fetch(
      runtime.url + '/api/monitors',
      post(form('https://public.example/health')),
    );
    assert.equal(r.status, 201);
    await runtime.tick();
    assert.equal(attempts.length, 2);
    assert.notEqual(attempts[0], attempts[1]);
    assert.equal((await db.prepare('SELECT state FROM checks').first()).state, 'UP');
  } finally {
    await runtime.close();
    db.close();
  }
});

test('verified LAN probes never fall back to a second address', async () => {
  const db = openLocalDatabase(':memory:');
  const attempts = [];
  let proof = '';
  const runtime = await startLocalRuntime({
    db,
    port: 0,
    schedule: false,
    resolver: async () => [record('192.168.1.10'), record('192.168.1.11')],
    transport: async (_url, resolved, method) => {
      attempts.push({ method, address: resolved.pin.address });
      if (method === 'GET') return { status: 200, body: proof };
      throw new Error('Verified address unreachable');
    },
  });
  try {
    const created = await fetch(
      runtime.url + '/api/monitors',
      post(form('https://private.example/health')),
    );
    assert.equal(created.status, 201);
    const monitor = await created.json();
    const endpoint = runtime.url + '/api/monitors/' + monitor.id;
    const detail = await (await fetch(endpoint, { headers })).json();
    proof = detail.verification.challenge;
    assert.equal((await fetch(endpoint + '/verify', post({}))).status, 200);
    await runtime.tick();
    assert.equal(attempts.length, 2);
    assert.equal(attempts[0].method, 'GET');
    assert.equal(attempts[1].method, 'HEAD');
    assert.equal(attempts[0].address, attempts[1].address);
    assert.equal((await db.prepare('SELECT state FROM checks').first()).state, 'DOWN');
  } finally {
    await runtime.close();
    db.close();
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { availability, classify, probe, target } from './probe.ts';
const allowed = 'example.com,example.org';
test('exact allowlist and HTTPS only', () => {
  assert.equal(target('https://example.com/', allowed).hostname, 'example.com');
  for (const u of [
    'http://example.com',
    'https://127.0.0.1',
    'https://example.com.evil.com',
    'https://example.com@evil.com',
    'https://example.com:444',
    'https://example.com/?token=x',
    'https://example.com/#a',
  ])
    assert.throws(() => target(u, allowed));
});
test('HTTP status classification and backoff', () => {
  assert.equal(classify(200, 100, 1000, null).state, 'UP');
  assert.equal(classify(200, 1100, 1000, null).state, 'SLOW');
  assert.equal(classify(503, 100, 1000, null).state, 'DOWN');
  assert.equal(classify(302, 100, 1000, null).state, 'REDIRECT');
  assert.equal(classify(403, 100, 1000, null).state, 'RESTRICTED');
  const now = Date.now();
  assert.ok(classify(429, 100, 1000, '600', now).retryAt! >= now + 600000);
});
test('probe does not follow redirects or fetch disallowed destinations', async () => {
  let calls = 0;
  const fetcher = async (_url: unknown, options?: RequestInit) => {
    calls++;
    assert.equal(options?.redirect, 'manual');
    assert.equal(options?.method, 'HEAD');
    return new Response(null, { status: 302, headers: { Location: 'https://127.0.0.1/' } });
  };
  assert.equal(
    (await probe('https://example.com', allowed, 1000, fetcher as typeof fetch)).state,
    'REDIRECT',
  );
  assert.equal(
    (await probe('https://evil.com', allowed, 1000, fetcher as typeof fetch)).state,
    'BLOCKED',
  );
  assert.equal(calls, 1);
});
test('no observations means no uptime value', () => {
  assert.equal(availability(0, 0), null);
  assert.equal(availability(8, 2), 80);
});

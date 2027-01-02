import type { Env, MonitorRow } from './types.ts';
import { cleanAlerts, discordDestination, dispatchAlerts } from './alerts.ts';
import { record, rows, snapshots } from './repository.ts';
import { localPolicy } from './runtime.ts';
import { probe } from './probe.ts';
import { DAY } from './presentation.ts';

export async function runChecks(
  env: Env,
  scheduledTime = Date.now(),
  fetcher: typeof fetch = fetch,
) {
  const now =
      Number.isFinite(scheduledTime) && scheduledTime > 0
        ? Math.min(Date.now(), scheduledTime)
        : Date.now(),
    lease = crypto.randomUUID();
  const destination = await discordDestination(env.HEX_DISCORD_WEBHOOK, env.HEX_ORIGIN);
  const due = await rows<MonitorRow>(
    env.DB.prepare(
      'UPDATE monitors SET lease_token=?,next_check_at=?+interval_seconds*1000 WHERE id IN(SELECT id FROM monitors WHERE enabled=1 AND next_check_at<=? ORDER BY next_check_at LIMIT 10) RETURNING *',
    ).bind(lease, now, now),
  );
  const policy = localPolicy(env);
  // Bound simultaneous network waits and isolate a failed write from other monitors.
  let failures = 0;
  for (let i = 0; i < due.length; i += 4) {
    const results = await Promise.allSettled(
      due
        .slice(i, i + 4)
        .map(async (m) =>
          record(
            env.DB,
            m,
            policy
              ? await policy.probe(m)
              : await probe(m.url, env.HEX_ALLOWED_HOSTS, m.slow_ms, fetcher),
            lease,
            destination,
          ),
        ),
    );
    failures += results.filter((r) => r.status === 'rejected').length;
  }
  if (failures) console.error('Hex: ' + failures + ' monitor checks could not be recorded');
  // Local ticks happen every minute, but rebuild only after a due check or
  // when the snapshot needs a freshness heartbeat. Keep alerts independent.
  try {
    const last = await env.DB.prepare(
      "SELECT generated_at FROM snapshots WHERE name='overview'",
    ).first<{ generated_at: number }>();
    if (due.length || !last || Date.now() - last.generated_at >= 300_000) {
      await env.DB.prepare('DELETE FROM checks WHERE checked_at<?')
        .bind(Date.now() - 30 * DAY)
        .run();
      await snapshots(env.DB);
    }
  } catch {
    console.error('Hex snapshot refresh failed');
  }
  // Monitoring results and snapshots remain independent of Discord delivery.
  // Always clean retained records, including after a webhook is disabled.
  try {
    await cleanAlerts(env.DB, Date.now());
    if (destination) await dispatchAlerts(env.DB, destination, fetcher);
  } catch {
    console.error('Hex alert queue processing failed');
  }
}

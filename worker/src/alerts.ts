// A single optional owner-configured webhook. No webhook values, HTTP bodies, or
// exception details may be logged, put in D1, or returned by the public/private API.
const DAY = 86_400_000;
const TTL = DAY;
const MAX_ATTEMPTS = 6;
const MAX_PER_CRON = 4;
const MAX_PENDING = 200;
const LEASE = 120_000;

export type Destination = { url: string; fingerprint: string };
type AlertEvent = 'OPENED' | 'RECOVERED';
type AlertRow = {
  id: string;
  incident_id: string;
  event: AlertEvent;
  kind: 'DOWN' | 'SLOW';
  monitor_name: string;
  opened_at: number;
  occurred_at: number;
  attempts: number;
  created_at: number;
  lease_token: string;
};

export async function discordDestination(secret: string | undefined): Promise<Destination | null> {
  // Require the official canonical HTTPS URL; reject queries, redirectors, ports,
  // alternate hosts, paths, user-info, and any percent-encoded segments.
  if (
    !secret ||
    !/^https:\/\/discord\.com\/api\/webhooks\/\d{17,20}\/[A-Za-z0-9_-]{40,160}$/.test(secret)
  )
    return null;
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)),
  );
  return {
    url: secret + '?wait=true',
    fingerprint: Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join(''),
  };
}

// These are statements included in the *same* D1 transaction as record(), before
// releasing its monitor lease. Recovery is queued prior to resolving the incident;
// opening is queued only if the freshly generated incident ID was actually inserted.
export function enqueueAlert(
  db: D1Database,
  destination: Destination,
  event: AlertEvent,
  monitorId: string,
  revision: number,
  lease: string,
  at: number,
  incidentId?: string,
) {
  const conditions = event === 'OPENED' ? 'i.id=?' : 'i.resolved_at IS NULL';
  const params = event === 'OPENED' ? [incidentId] : [];
  return db
    .prepare(
      `INSERT OR IGNORE INTO alert_outbox(id,incident_id,event,kind,monitor_name,opened_at,occurred_at,recipient,created_at,next_attempt_at)
    SELECT i.id||':'||?,i.id,?,i.kind,m.name,i.opened_at,?,?,?,?
    FROM incidents i JOIN monitors m ON m.id=i.monitor_id
    WHERE m.id=? AND m.revision=? AND m.lease_token=? AND m.enabled=1 AND ${conditions}
      AND (SELECT COUNT(*) FROM alert_outbox WHERE status IN ('PENDING','SENDING'))<?`,
    )
    .bind(
      event,
      event,
      at,
      destination.fingerprint,
      at,
      at,
      monitorId,
      revision,
      lease,
      ...params,
      MAX_PENDING,
    );
}

export async function cleanAlerts(db: D1Database, now: number) {
  await db.batch([
    // An expired sending lease could mean a successful POST whose acknowledgement
    // was lost. Mark it uncertain rather than retrying and duplicating an alert.
    db
      .prepare(
        "UPDATE alert_outbox SET status='UNCERTAIN',finished_at=?,lease_token=NULL,lease_until=NULL,last_error='LEASE_EXPIRED' WHERE status='SENDING' AND lease_until<=?",
      )
      .bind(now, now),
    db
      .prepare(
        "UPDATE alert_outbox SET status='FAILED',finished_at=?,last_error='EXPIRED' WHERE status='PENDING' AND created_at<=?",
      )
      .bind(now, now - TTL),
    db
      .prepare(
        "DELETE FROM alert_outbox WHERE created_at<? AND status NOT IN ('PENDING','SENDING')",
      )
      .bind(now - 7 * DAY),
  ]);
}
function escapeDiscordName(name: string) {
  return name.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[\\`*_{}\[\]()<>|~]/g, '\\$&');
}
function discordMessage(row: AlertRow) {
  const recovered = row.event === 'RECOVERED';
  return {
    username: 'Hex',
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: recovered
          ? 'Serviço recuperado'
          : row.kind === 'DOWN'
            ? 'Indisponibilidade confirmada'
            : 'Instabilidade confirmada',
        color: recovered ? 0x299c70 : row.kind === 'DOWN' ? 0xcb3038 : 0xdca54a,
        description: recovered
          ? 'A Hex confirmou que o serviço voltou a responder normalmente.'
          : 'A Hex confirmou o incidente após duas checagens anormais consecutivas.',
        fields: [
          { name: 'Serviço', value: escapeDiscordName(row.monitor_name), inline: true },
          {
            name: recovered ? 'Início do incidente' : 'Confirmado em',
            value: `<t:${Math.floor(row.opened_at / 1000)}:F>`,
            inline: true,
          },
          ...(recovered
            ? [
                {
                  name: 'Recuperado em',
                  value: `<t:${Math.floor(row.occurred_at / 1000)}:F>`,
                  inline: true,
                },
              ]
            : []),
        ],
        timestamp: new Date(row.occurred_at).toISOString(),
      },
    ],
  };
}
type Outcome =
  | { state: 'SENT' }
  | { state: 'RETRY'; retryAt: number }
  | { state: 'FAILED' | 'UNCERTAIN'; reason: string };
async function deliver(
  destination: Destination,
  row: AlertRow,
  fetcher: typeof fetch,
  now: number,
): Promise<Outcome> {
  let response: Response;
  try {
    response = await fetcher(destination.url, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(discordMessage(row)),
    });
  } catch {
    return { state: 'UNCERTAIN', reason: 'NETWORK_OR_TIMEOUT' };
  }
  // Do not inspect Discord's body (may contain credential-related data).
  const status = response.status,
    retryAfter = response.headers.get('Retry-After');
  try {
    await response.body?.cancel();
  } catch {
    /* HTTP status is already known */
  }
  if (status >= 200 && status < 300) return { state: 'SENT' };
  if (status === 429) {
    // Discord's Retry-After is measured in seconds and can be fractional.
    const seconds = retryAfter !== null ? Number(retryAfter) : NaN;
    const delay =
      Number.isFinite(seconds) && seconds >= 0 ? Math.min(7 * DAY, Math.ceil(seconds * 1000)) : 0;
    return { state: 'RETRY', retryAt: now + Math.max(delay, 60_000 * 2 ** (row.attempts - 1)) };
  }
  // A server error, like a network interruption, could have happened after a
  // side effect. Discord lacks idempotency keys; don't blindly send it again.
  if (status >= 500) return { state: 'UNCERTAIN', reason: 'DISCORD_5XX' };
  return {
    state: 'FAILED',
    reason: status >= 300 && status < 400 ? 'REDIRECT_REJECTED' : 'DISCORD_4XX',
  };
}

export async function dispatchAlerts(
  db: D1Database,
  destination: Destination,
  fetcher: typeof fetch = fetch,
  clock: () => number = Date.now,
) {
  // Four bounded sequential requests, and at most two D1 round trips per
  // attempted delivery. Claims are atomic even when Cron invocations overlap.
  for (let i = 0; i < MAX_PER_CRON; i++) {
    const now = clock(),
      lease = crypto.randomUUID();
    const row = await db
      .prepare(
        `UPDATE alert_outbox SET status='SENDING',attempts=attempts+1,lease_token=?,lease_until=?
      WHERE id=(SELECT a.id FROM alert_outbox a
        WHERE a.recipient=? AND a.status='PENDING' AND a.attempts<? AND a.next_attempt_at<=? AND a.created_at>?
        AND NOT EXISTS (SELECT 1 FROM alert_outbox b WHERE b.recipient=a.recipient AND b.last_error='RATE_LIMIT' AND b.next_attempt_at>?)
        AND (a.event='OPENED' OR NOT EXISTS(SELECT 1 FROM alert_outbox o WHERE o.incident_id=a.incident_id AND o.event='OPENED' AND o.status IN ('PENDING','SENDING')))
        ORDER BY a.created_at,a.event,a.id LIMIT 1)
      RETURNING *`,
      )
      .bind(lease, now + LEASE, destination.fingerprint, MAX_ATTEMPTS, now, now - TTL, now)
      .first<AlertRow>();
    if (!row) return;
    const outcome = await deliver(destination, row, fetcher, clock());
    const completed = clock();
    let state: string = outcome.state,
      retryAt = completed,
      lastError: string | null = null,
      finished: number | null = completed;
    if (outcome.state === 'RETRY') {
      retryAt = outcome.retryAt;
      lastError = 'RATE_LIMIT';
      if (row.attempts < MAX_ATTEMPTS && retryAt < row.created_at + TTL) {
        state = 'PENDING';
        finished = null;
      } else state = 'FAILED';
    } else if (outcome.state !== 'SENT') lastError = outcome.reason;
    await db
      .prepare(
        `UPDATE alert_outbox SET status=?,next_attempt_at=?,last_error=?,finished_at=?,lease_token=NULL,lease_until=NULL
      WHERE id=? AND status='SENDING' AND lease_token=?`,
      )
      .bind(state, retryAt, lastError, finished, row.id, lease)
      .run();
    if (outcome.state === 'RETRY') return; // respect the destination's rate limit
  }
}

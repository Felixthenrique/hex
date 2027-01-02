import { randomBytes, timingSafeEqual } from 'node:crypto';
import { classify } from '../worker/src/probe.ts';
import {
  parseLocalUrl,
  resolveTarget,
  requestPinned,
  TargetPolicyError,
  verificationPath,
} from './network.mjs';
const CHALLENGE_TTL = 30 * 60_000;
const token = () => randomBytes(32).toString('base64url');
const blocked = (reason) => ({ state: 'BLOCKED', latencyMs: null, httpStatus: null, reason });
const proofUrl = (origin) => origin + verificationPath;
function present(row) {
  if (!row) return null;
  return {
    required: true,
    verified: row.verified_at !== null,
    verificationUrl: proofUrl(row.origin),
    challenge: row.verified_at === null ? row.challenge : undefined,
    expiresAt: row.verified_at === null ? new Date(row.expires_at).toISOString() : undefined,
  };
}
export function localPolicy(db, { resolver, transport = requestPinned, clock = Date.now } = {}) {
  const get = (id) =>
    db.prepare('SELECT * FROM hex_local_target_proofs WHERE monitor_id=?').bind(id).first();
  const fresh = (id, url, resolved, now) =>
    db
      .prepare(
        `INSERT INTO hex_local_target_proofs(monitor_id,origin,addresses,challenge,expires_at,verified_at)
      SELECT id,?,?,?,?,NULL FROM monitors WHERE id=?
      ON CONFLICT(monitor_id) DO UPDATE SET origin=excluded.origin,addresses=excluded.addresses,challenge=excluded.challenge,expires_at=excluded.expires_at,verified_at=NULL
      WHERE hex_local_target_proofs.origin<>excluded.origin OR hex_local_target_proofs.addresses<>excluded.addresses
        OR (hex_local_target_proofs.verified_at IS NULL AND hex_local_target_proofs.expires_at<=?)`,
      )
      .bind(url.origin, resolved.key, token(), now + CHALLENGE_TTL, id, now);
  async function invalidate(id) {
    await db
      .prepare(
        'UPDATE hex_local_target_proofs SET verified_at=NULL,expires_at=0 WHERE monitor_id=?',
      )
      .bind(id)
      .run();
  }
  async function prepare(input) {
    const url = parseLocalUrl(input),
      resolved = await resolveTarget(url, resolver);
    // No network request is sent at registration (DNS only).
    return {
      url,
      metadata: resolved.kind === 'private' ? (id) => fresh(id, url, resolved, clock()) : undefined,
    };
  }
  async function probe(monitor) {
    const start = performance.now(),
      deadline = start + 7000;
    let url, resolved;
    try {
      url = parseLocalUrl(monitor.url);
      resolved = await resolveTarget(url, resolver, Math.max(1, deadline - performance.now()));
    } catch (error) {
      if (error instanceof TargetPolicyError && error.kind !== 'DNS') await invalidate(monitor.id);
      return blocked(
        error instanceof TargetPolicyError ? error.message : 'Não foi possível validar o destino.',
      );
    }
    let proof = await get(monitor.id);
    // Once a monitor has required proof, even a later change to a public address
    // requires a new challenge. Every probe compares the entire canonical set.
    if (resolved.kind === 'private' || proof) {
      if (
        !proof ||
        proof.origin !== url.origin ||
        proof.addresses !== resolved.key ||
        proof.verified_at === null
      ) {
        await fresh(monitor.id, url, resolved, clock()).run();
        return blocked('Verificação de controle do destino necessária.');
      }
    }
    // Public endpoints can retry a limited number of already validated IPs.
    // Private proofs match the originally pinned address, so never fall back
    // to another private address without a separate proof.
    const pins =
      resolved.kind === 'public' && !proof ? resolved.addresses.slice(0, 3) : [resolved.pin];
    for (let i = 0; i < pins.length; i++) {
      const remaining = deadline - performance.now();
      if (remaining <= 0) break;
      try {
        const response = await transport(
          url,
          { ...resolved, pin: pins[i] },
          'HEAD',
          undefined,
          Math.max(1, Math.floor(remaining / (pins.length - i))),
        );
        return classify(
          response.status,
          Math.max(0, Math.round(performance.now() - start)),
          monitor.slow_ms,
          response.retryAfter,
        );
      } catch {
        /* Try another previously validated public address within the total deadline. */
      }
    }
    return {
      state: 'DOWN',
      latencyMs: null,
      httpStatus: null,
      reason: 'Sem resposta HTTPS ou conexão interrompida',
    };
  }
  const verifying = new Set();
  async function verify(monitor) {
    const id = monitor.id;
    if (verifying.has(id))
      return { status: 409, message: 'Já existe uma verificação em andamento.' };
    verifying.add(id);
    try {
      const previous = await get(id);
      if (!previous)
        return { status: 400, message: 'Este monitor não precisa de verificação de rede privada.' };
      let url, resolved;
      try {
        url = parseLocalUrl(monitor.url);
        resolved = await resolveTarget(url, resolver);
      } catch (error) {
        if (error instanceof TargetPolicyError && error.kind !== 'DNS') await invalidate(id);
        return {
          status: 400,
          message:
            error instanceof TargetPolicyError
              ? error.message
              : 'Não foi possível validar o destino.',
        };
      }
      const now = clock();
      if (
        previous.origin !== url.origin ||
        previous.addresses !== resolved.key ||
        (previous.expires_at <= now && previous.verified_at === null)
      ) {
        await fresh(id, url, resolved, now).run();
        return {
          status: 409,
          message:
            'Endereço alterado ou código expirado. Publique o novo código antes de verificar.',
        };
      }
      if (previous.verified_at !== null) return { status: 200, verification: present(previous) };
      let response;
      try {
        response = await transport(new URL(proofUrl(url.origin)), resolved, 'GET');
      } catch {
        return {
          status: 400,
          message:
            'Não foi possível ler o arquivo com HTTPS válido. Confira o endereço e o certificado.',
        };
      }
      const actual = Buffer.from(String(response.body).replace(/\r?\n$/, ''));
      const expected = Buffer.from(previous.challenge);
      if (
        response.status !== 200 ||
        actual.length !== expected.length ||
        !timingSafeEqual(actual, expected)
      )
        return {
          status: 400,
          message: 'Arquivo de verificação incorreto. Confira o conteúdo exato e tente novamente.',
        };
      // Confirm against a fresh DNS set after the request, not just the lookup
      // used for this connection. A concurrent DNS change invalidates this proof.
      let rechecked;
      try {
        rechecked = await resolveTarget(url, resolver);
      } catch (error) {
        await invalidate(id);
        return {
          status: 409,
          message: 'O DNS mudou ou ficou indisponível durante a verificação. Gere um novo código.',
        };
      }
      if (rechecked.key !== resolved.key) {
        await fresh(id, url, rechecked, clock()).run();
        return {
          status: 409,
          message: 'O DNS mudou durante a verificação. Publique o novo código.',
        };
      }
      const result = await db.batch([
        db
          .prepare(
            `UPDATE hex_local_target_proofs SET verified_at=? WHERE monitor_id=? AND origin=? AND addresses=? AND challenge=? AND verified_at IS NULL AND expires_at>?
          RETURNING monitor_id`,
          )
          .bind(clock(), id, url.origin, resolved.key, previous.challenge, clock()),
        db
          .prepare(
            `UPDATE monitors SET next_check_at=?,revision=revision+1,lease_token=NULL,current_state='PENDING',last_checked_at=NULL,last_latency_ms=NULL,last_http_status=NULL
          WHERE id=? AND EXISTS(SELECT 1 FROM hex_local_target_proofs WHERE monitor_id=? AND origin=? AND addresses=? AND challenge=? AND verified_at IS NOT NULL)`,
          )
          .bind(clock(), id, id, url.origin, resolved.key, previous.challenge),
      ]);
      if (!result[0].results.length)
        return {
          status: 409,
          message: 'O código mudou ou expirou durante a verificação. Tente novamente.',
        };
      return { status: 200, verification: present(await get(id)) };
    } finally {
      verifying.delete(id);
    }
  }
  return { prepare, probe, verification: async (id) => present(await get(id)), verify };
}

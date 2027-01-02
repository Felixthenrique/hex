import type { Env } from './types.ts';

export function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
    },
  });
}

export function error(message: string, status = 400) {
  return json({ message }, status);
}

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function formatInput(v: unknown) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ApiError('Dados inválidos.');
  const f = v as Record<string, unknown>;
  if (typeof f.name !== 'string' || !f.name.trim() || f.name.trim().length > 80)
    throw new ApiError('Nome deve ter entre 1 e 80 caracteres.');
  if (
    typeof f.intervalSeconds !== 'number' ||
    !Number.isInteger(f.intervalSeconds) ||
    f.intervalSeconds < 300 ||
    f.intervalSeconds > 3600 ||
    f.intervalSeconds % 300
  )
    throw new ApiError('Intervalo deve ser de 5 a 60 minutos, em múltiplos de 5.');
  if (
    typeof f.slowMs !== 'number' ||
    !Number.isInteger(f.slowMs) ||
    f.slowMs < 100 ||
    f.slowMs > 10000
  )
    throw new ApiError('Latência deve ficar entre 100 e 10000 ms.');
  if (typeof f.publicVisible !== 'boolean') throw new ApiError('Visibilidade inválida.');
  return {
    name: f.name.trim(),
    interval: f.intervalSeconds,
    slow: f.slowMs,
    pub: Number(f.publicVisible),
    url: f.url,
    enabled: f.enabled,
  };
}

export async function body(req: Request) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get('Content-Type') || ''))
    throw new ApiError('Envie dados JSON.', 415);
  const limit = 4096,
    length = Number(req.headers.get('Content-Length'));
  if (Number.isFinite(length) && length > limit) throw new ApiError('Dados muito grandes.', 413);
  const reader = req.body?.getReader();
  if (!reader) throw new ApiError('JSON inválido.');
  let bytes = 0,
    text = '';
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        void reader.cancel().catch(() => {});
        throw new ApiError('Dados muito grandes.', 413);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text) as unknown;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError('JSON inválido.');
  } finally {
    reader.releaseLock();
  }
}

export async function authorized(req: Request, env: Env) {
  const url = new URL(req.url);
  if (
    env.HEX_DEVELOPMENT === '1' &&
    ['127.0.0.1', 'localhost'].includes(url.hostname) &&
    req.headers.get('X-Hex-Client') === 'local'
  )
    return true;
  const token = env.HEX_OWNER_TOKEN;
  const offered = req.headers.get('Authorization');
  if (!token || token.length < 32 || !offered?.startsWith('Bearer ') || offered.length > 512)
    return false;
  const enc = new TextEncoder();
  const a = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(offered.slice(7))));
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(token)));
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function mutationAllowed(req: Request, env: Env) {
  const from = req.headers.get('Origin');
  const here = new URL(req.url).origin;
  if (
    req.headers.get('X-Hex-Client') !== 'local' ||
    (from !== null && from !== here && from !== env.HEX_ORIGIN)
  )
    throw new ApiError('Operação não autorizada.', 403);
}

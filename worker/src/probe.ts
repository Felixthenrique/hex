import packageInfo from '../../frontend/package.json' with { type: 'json' };
const { version } = packageInfo;

export type State =
  | 'PENDING'
  | 'UP'
  | 'SLOW'
  | 'DOWN'
  | 'BACKOFF'
  | 'RESTRICTED'
  | 'REDIRECT'
  | 'BLOCKED'
  | 'PAUSED';
export type CheckResult = {
  state: Exclude<State, 'PENDING' | 'PAUSED'>;
  latencyMs: number | null;
  httpStatus: number | null;
  reason: string;
  retryAt?: number;
};

export function target(input: unknown, allowlist: string): URL {
  if (typeof input !== 'string' || input.length > 500 || input !== input.trim())
    throw new Error('URL HTTPS inválida.');
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error('URL HTTPS inválida.');
  }
  const hosts = new Set(
    allowlist
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
  // The production worker can reach only owner-configured public hostnames. No IP literals,
  // redirects, user-info, custom ports, fragments or queries are accepted.
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.hash ||
    url.search ||
    !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(url.hostname) ||
    !hosts.has(url.hostname) ||
    /^\d+(?:\.\d+){3}$/.test(url.hostname) ||
    url.hostname.endsWith('.local') ||
    url.hostname === 'localhost' ||
    url.hostname.endsWith('.localhost') ||
    url.hostname.endsWith('.internal')
  )
    throw new Error('URL fora da lista de domínios HTTPS autorizados.');
  return url;
}

export function classify(
  status: number,
  latency: number,
  slowMs: number,
  retryAfter: string | null,
  now = Date.now(),
): CheckResult {
  const elapsed =
    Number.isFinite(latency) && latency >= 0 ? Math.min(Math.round(latency), 60_000) : null;
  if (!Number.isInteger(status) || status < 100 || status > 599)
    return { state: 'DOWN', latencyMs: elapsed, httpStatus: null, reason: 'Código HTTP inválido' };
  if (elapsed === null)
    return {
      state: 'DOWN',
      latencyMs: null,
      httpStatus: status,
      reason: 'Tempo de resposta inválido',
    };
  latency = elapsed;
  if (status === 429) {
    const maxDelay = 7 * 86_400_000;
    let delay = 900_000;
    if (retryAfter && /^\d+$/.test(retryAfter))
      delay = Math.min(maxDelay, Number(retryAfter) * 1000);
    else if (retryAfter) {
      const n = Date.parse(retryAfter);
      if (Number.isFinite(n)) delay = n - now;
    }
    return {
      state: 'BACKOFF',
      latencyMs: latency,
      httpStatus: status,
      reason: 'Limite da fonte',
      retryAt: now + Math.max(300_000, Math.min(maxDelay, delay)),
    };
  }
  if (status >= 300 && status < 400)
    return {
      state: 'REDIRECT',
      latencyMs: latency,
      httpStatus: status,
      reason: 'Redirecionamento não seguido',
    };
  if (status === 401 || status === 403 || status === 405 || status === 451)
    return {
      state: 'RESTRICTED',
      latencyMs: latency,
      httpStatus: status,
      reason: 'A fonte restringiu a verificação',
    };
  if (status >= 200 && status < 300)
    return {
      state: latency > slowMs ? 'SLOW' : 'UP',
      latencyMs: latency,
      httpStatus: status,
      reason: latency > slowMs ? 'Resposta lenta' : 'HTTPS disponível',
    };
  return {
    state: 'DOWN',
    latencyMs: latency,
    httpStatus: status,
    reason: 'Resposta HTTP não saudável',
  };
}

export async function probe(
  url: string,
  allowlist: string,
  slowMs: number,
  fetcher: typeof fetch = fetch,
): Promise<CheckResult> {
  let endpoint: URL;
  try {
    endpoint = target(url, allowlist);
  } catch {
    return {
      state: 'BLOCKED',
      latencyMs: null,
      httpStatus: null,
      reason: 'Domínio não autorizado',
    };
  }
  const start = performance.now();
  try {
    const response = await fetcher(endpoint.toString(), {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(7000),
      headers: { 'User-Agent': 'Hex-Uptime/' + version, Accept: '*/*' },
    });
    const elapsed = Math.max(0, Math.round(performance.now() - start));
    await response.body?.cancel();
    return classify(response.status, elapsed, slowMs, response.headers.get('Retry-After'));
  } catch {
    return {
      state: 'DOWN',
      latencyMs: null,
      httpStatus: null,
      reason: 'Sem resposta HTTPS ou conexão interrompida',
    };
  }
}

export function availability(up: number, down: number) {
  return up + down ? (100 * up) / (up + down) : null;
}

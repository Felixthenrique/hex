import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { request } from 'node:https';
import { checkServerIdentity } from 'node:tls';

export const verificationPath = '/.well-known/hex-verification.txt';
const MAX_URL = 500,
  MAX_ADDRESSES = 32,
  TIMEOUT = 7000,
  MAX_PROOF_BYTES = 256;
const ipv4Private = new BlockList(),
  ipv4Forbidden = new BlockList(),
  ipv6Public = new BlockList(),
  ipv6Forbidden = new BlockList();
for (const [addr, prefix] of [
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
])
  ipv4Private.addSubnet(addr, prefix, 'ipv4');
// Conservative policy: never contact special-use, loopback, link-local, carrier
// NAT, documentation, benchmark, multicast, reserved or known cloud metadata IPs.
for (const [addr, prefix] of [
  ['0.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
  ['168.63.129.16', 32],
])
  ipv4Forbidden.addSubnet(addr, prefix, 'ipv4');
// Only ordinary global-unicast IPv6; reject ULA, mapped/translated addresses,
// link-local, multicast, documentation and tunneling/special-purpose ranges.
ipv6Public.addSubnet('2000::', 3, 'ipv6');
for (const [addr, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
])
  ipv6Forbidden.addSubnet(addr, prefix, 'ipv6');
export class TargetPolicyError extends Error {
  constructor(message, kind = 'BLOCKED') {
    super(message);
    this.kind = kind;
  }
}
const forbidden = () =>
  new TargetPolicyError(
    'Destino reservado, sensível ou não permitido pela política de rede da Hex.',
  );
const hostnameOf = (url) => url.hostname.replace(/^\[|\]$/g, '');
export function parseLocalUrl(input) {
  if (typeof input !== 'string' || !input || input.length > MAX_URL || /[\s\\?#]/.test(input))
    throw new TargetPolicyError('Informe uma URL HTTPS sem credenciais, parâmetros ou fragmentos.');
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new TargetPolicyError('URL HTTPS inválida.');
  }
  if (
    !input.startsWith('https://') ||
    input.slice(8).split('/')[0].includes('@') ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new TargetPolicyError('Informe uma URL HTTPS sem credenciais, parâmetros ou fragmentos.');
  const host = hostnameOf(url);
  if (
    !host ||
    host.length > 253 ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.') ||
    host === 'metadata.google.internal' ||
    host === 'instance-data'
  )
    throw forbidden();
  if (
    !isIP(host) &&
    !host.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  )
    throw new TargetPolicyError('Nome de domínio inválido.');
  // Literal IPs must be checked before even attempting name resolution.
  if (isIP(host)) classifyAddress(host);
  return url;
}
export function classifyAddress(raw) {
  if (typeof raw !== 'string' || raw.includes('%')) throw forbidden();
  const family = isIP(raw);
  if (family === 4) {
    if (ipv4Forbidden.check(raw, 'ipv4')) throw forbidden();
    return { address: raw, family, kind: ipv4Private.check(raw, 'ipv4') ? 'private' : 'public' };
  }
  if (family === 6) {
    if (!ipv6Public.check(raw, 'ipv6') || ipv6Forbidden.check(raw, 'ipv6')) throw forbidden();
    return { address: hostnameOf(new URL('https://[' + raw + ']/')), family, kind: 'public' };
  }
  throw forbidden();
}
export async function resolveTarget(url, resolver = lookup, timeoutMs = TIMEOUT) {
  const hostname = hostnameOf(url),
    literal = isIP(hostname);
  let timeout, result;
  try {
    result = literal
      ? [{ address: hostname, family: literal }]
      : await Promise.race([
          resolver(hostname, { all: true, verbatim: true }),
          new Promise((_, reject) => {
            timeout = setTimeout(() => reject(Error('DNS timeout')), Math.max(1, timeoutMs));
          }),
        ]);
  } catch {
    throw new TargetPolicyError('Não foi possível resolver o domínio.', 'DNS');
  } finally {
    clearTimeout(timeout);
  }
  if (!Array.isArray(result) || !result.length || result.length > MAX_ADDRESSES)
    throw new TargetPolicyError(
      'Não foi possível obter um conjunto seguro de endereços DNS.',
      'DNS',
    );
  const unique = new Map();
  for (const item of result) {
    const checked = classifyAddress(item.address);
    if (item.family !== checked.family) throw forbidden();
    unique.set(checked.address, checked);
  }
  const records = [...unique.values()].sort((a, b) => a.address.localeCompare(b.address));
  if (records.some((r) => r.kind !== records[0].kind))
    throw new TargetPolicyError('DNS misto (público e privado) não é permitido.');
  return {
    kind: records[0].kind,
    addresses: records,
    pin: records[0],
    key: JSON.stringify(records.map((r) => r.address)),
  };
}
// Do not use fetch() for monitor targets. Native HTTPS gets exactly the
// already-classified address in its lookup callback, with strict certificate
// validation for the original hostname. No agents, proxies, or redirects.
export function requestPinned(url, resolved, method, requester = request, timeoutMs = TIMEOUT) {
  if (method !== 'HEAD' && method !== 'GET') throw new Error('Método de checagem inválido.');
  if (method === 'GET' && url.pathname !== verificationPath)
    throw new Error('Caminho de verificação inválido.');
  const host = hostnameOf(url),
    pin = resolved.pin;
  return new Promise((resolve, reject) => {
    let req,
      finished = false,
      deadline;
    const done = (error, value) => {
      if (finished) return;
      finished = true;
      clearTimeout(deadline);
      error ? reject(new Error('Conexão HTTPS não concluída.')) : resolve(value);
    };
    const safeLookup = (requested, options, cb) => {
      if (requested !== host) {
        cb(new Error('Nome fora do destino validado.'));
        return;
      }
      if (typeof options === 'object' && options.all)
        cb(null, [{ address: pin.address, family: pin.family }]);
      else cb(null, pin.address, pin.family);
    };
    try {
      req = requester(
        url,
        {
          method,
          agent: false,
          rejectUnauthorized: true,
          servername: isIP(host) ? undefined : host,
          checkServerIdentity: (_name, cert) => checkServerIdentity(host, cert),
          lookup: safeLookup,
          family: pin.family,
          autoSelectFamily: false,
          headers: {
            Accept: method === 'GET' ? 'text/plain' : '*/*',
            'Accept-Encoding': 'identity',
            'User-Agent': 'Hex-Uptime/0.1',
          },
        },
        (response) => {
          const status = response.statusCode ?? 0,
            retryAfter =
              typeof response.headers['retry-after'] === 'string'
                ? response.headers['retry-after']
                : null;
          if (method === 'HEAD' || status !== 200) {
            done(null, { status, retryAfter, body: '' });
            response.destroy();
            return;
          }
          const chunks = [];
          let size = 0;
          response.on('data', (chunk) => {
            size += chunk.length;
            if (size > MAX_PROOF_BYTES) {
              done(Error('Prova excede o limite.'));
              req?.destroy();
              return;
            }
            chunks.push(chunk);
          });
          response.on('end', () =>
            done(null, { status, retryAfter, body: Buffer.concat(chunks).toString('utf8') }),
          );
          response.on('error', (error) => done(error));
          response.on('aborted', () => done(Error('Resposta interrompida.')));
        },
      );
      req.on('error', (error) => done(error));
      if (!finished)
        deadline = setTimeout(
          () => {
            done(Error('Tempo limite atingido.'));
            req.destroy();
          },
          Math.max(1, timeoutMs),
        );
      req.end();
    } catch (error) {
      done(error);
      req?.destroy();
    }
  });
}

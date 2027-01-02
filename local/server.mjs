import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../worker/src/index.ts';
import { runChecks } from '../worker/src/scheduler.ts';
import { localPolicy } from './policy.mjs';

const defaultAssets = fileURLToPath(new URL('../frontend/dist/', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
};
const safeHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};
const errorResponse = (message, status) =>
  Response.json({ message }, { status, headers: safeHeaders });

function assets(root) {
  root = resolve(root);
  return {
    async fetch(request) {
      if (request.method !== 'GET' && request.method !== 'HEAD')
        return errorResponse('Método não permitido.', 405);
      let pathname;
      try {
        pathname = decodeURIComponent(new URL(request.url).pathname);
      } catch {
        return errorResponse('Endereço inválido.', 400);
      }
      if (
        pathname.includes('\\') ||
        pathname.includes('\0') ||
        pathname.split('/').some((s) => s === '..' || s.startsWith('.'))
      )
        return errorResponse('Endereço inválido.', 400);
      let file = resolve(root, '.' + pathname);
      if (file !== root && !file.startsWith(root + sep))
        return errorResponse('Endereço inválido.', 400);
      try {
        if (!(await stat(file)).isFile()) file = resolve(root, 'index.html');
      } catch {
        if (extname(pathname)) return errorResponse('Arquivo não encontrado.', 404);
        file = resolve(root, 'index.html');
      }
      try {
        const bytes = await readFile(file);
        return new Response(request.method === 'HEAD' ? null : bytes, {
          headers: {
            ...safeHeaders,
            'Content-Type': types[extname(file)] ?? 'application/octet-stream',
            'Cache-Control': extname(file) === '.html' ? 'no-store' : 'public, max-age=60',
          },
        });
      } catch {
        return errorResponse('Interface não compilada. Execute npm run build.', 503);
      }
    },
  };
}
async function readBody(req) {
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 4096) {
      const error = new Error('Corpo muito grande.');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
export async function startLocalRuntime({
  db,
  port = 15221,
  assetRoot = defaultAssets,
  fetcher = fetch,
  webhook,
  schedule = true,
  resolver,
  transport,
  clock,
}) {
  let current = null,
    timer = null,
    stopping = false;
  const env = {
    DB: db,
    ASSETS: assets(assetRoot),
    HEX_ALLOWED_HOSTS: '',
    HEX_LOCAL_POLICY: localPolicy(db, { resolver, transport, clock }),
    HEX_ORIGIN: '',
    HEX_DEVELOPMENT: '1',
    HEX_RUNTIME: 'node-sqlite',
    HEX_DISCORD_WEBHOOK: webhook,
  };
  const server = createServer(async (req, res) => {
    try {
      const p = server.address()?.port;
      const host = req.headers.host;
      // Binding AND Host header checks prevent DNS rebinding and LAN exposure.
      if (!p || !['127.0.0.1:' + p, 'localhost:' + p].includes(host)) {
        res.writeHead(403, safeHeaders).end('Acesso restrito ao computador local.');
        return;
      }
      if (!req.url?.startsWith('/') || req.url.startsWith('//')) {
        res.writeHead(400, safeHeaders).end('Endereço inválido.');
        return;
      }
      if (
        req.url.startsWith('/api/') &&
        req.headers.origin &&
        req.headers.origin !== 'http://' + host
      ) {
        res.writeHead(403, safeHeaders).end('Origem não autorizada.');
        return;
      }
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers))
        if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      const method = req.method ?? 'GET';
      const body = ['GET', 'HEAD'].includes(method) ? undefined : await readBody(req);
      const request = new Request('http://' + host + req.url, { method, headers, body });
      const response = await worker.fetch(request, env);
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
      res.end(method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      if (!res.headersSent) res.writeHead(error.status === 413 ? 413 : 500, safeHeaders);
      res.end(
        error.status === 413 ? 'Corpo muito grande.' : 'Não foi possível concluir a operação.',
      );
    }
  });
  // Call the exact same scheduler as Cloudflare. It claims only monitors that
  // are due, so the 60-second tick doesn't create extra measurements.
  const tick = () => {
    if (stopping || current) return current ?? Promise.resolve();
    current = runChecks(env, Date.now(), fetcher).finally(() => {
      current = null;
    });
    return current;
  };
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  const url = 'http://127.0.0.1:' + server.address().port;
  env.HEX_ORIGIN = url;
  if (schedule) {
    const cycle = () =>
      void tick().catch(() =>
        console.error('A Hex não conseguiu realizar a checagem; tentará novamente.'),
      );
    cycle();
    timer = setInterval(cycle, 60_000);
  }
  async function close() {
    stopping = true;
    if (timer) clearInterval(timer);
    await new Promise((resolve) => server.close(resolve));
    await current?.catch(() => {});
  }
  return { url, tick, close, server };
}

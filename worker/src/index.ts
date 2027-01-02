import { ApiError, authorized, error, json, mutationAllowed } from './http.ts';
import { create, detail, get, rows, snapshot, snapshots, update } from './repository.ts';
import type { Env, IncidentRow } from './types.ts';
import { incident } from './presentation.ts';
import { localPolicy, version } from './runtime.ts';
import { runChecks } from './scheduler.ts';

export default {
  async fetch(req, env): Promise<Response> {
    const path = new URL(req.url).pathname;
    if (!path.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      if (req.method === 'GET' && path === '/api/health')
        return json({
          status: 'ok',
          version,
          runtime: env.HEX_RUNTIME === 'node-sqlite' ? 'node-sqlite' : 'cloudflare-worker',
        });
      if (req.method === 'GET' && path === '/api/status') {
        const data = await snapshot(env.DB, 'status');
        // Check current visibility even if a previous snapshot regeneration failed.
        const visible = new Set(
          (
            await rows<{ id: string }>(
              env.DB.prepare('SELECT id FROM monitors WHERE public_visible=1'),
            )
          ).map((x) => x.id),
        );
        const projected = <T extends { monitorId: string }>(items: T[]) =>
          items.filter((x) => visible.has(x.monitorId)).map(({ monitorId: _, ...rest }) => rest);
        return json({
          monitors: projected(data.monitors),
          incidents: projected(data.incidents),
          asOf: data.asOf,
        });
      }
      if (!(await authorized(req, env)))
        return error('Acesso privado. Entre com a credencial do proprietário.', 401);
      if (req.method === 'GET' && path === '/api/overview')
        return json(await snapshot(env.DB, 'overview'));
      if (req.method === 'GET' && path === '/api/incidents')
        return json(
          (
            await rows<IncidentRow>(
              env.DB.prepare(
                'SELECT i.*,m.name AS monitor_name FROM incidents i JOIN monitors m ON m.id=i.monitor_id ORDER BY i.opened_at DESC LIMIT 100',
              ),
            )
          ).map(incident),
        );
      if (req.method === 'POST' && path === '/api/monitors') {
        mutationAllowed(req, env);
        return await create(env, req);
      }
      const verification = path.match(/^\/api\/monitors\/([0-9a-f-]{36})\/verify$/);
      if (verification && req.method === 'POST') {
        const policy = localPolicy(env);
        if (!policy) return error('Verificação de rede privada indisponível neste ambiente.', 404);
        mutationAllowed(req, env);
        const result = await policy.verify(await get(env.DB, verification[1]));
        if (result.status === 200) await snapshots(env.DB);
        return json(
          result.status === 200 ? result.verification : { message: result.message },
          result.status,
        );
      }
      const match = path.match(/^\/api\/monitors\/([0-9a-f-]{36})$/);
      if (match) {
        if (req.method === 'GET') return json(await detail(env.DB, match[1], localPolicy(env)));
        if (req.method === 'PATCH') {
          mutationAllowed(req, env);
          return await update(env, match[1], req);
        }
      }
      return error('Rota não encontrada.', 404);
    } catch (e) {
      if (e instanceof ApiError) return error(e.message, e.status);
      console.error('Hex request failed', e);
      return error('Não foi possível concluir a operação.', 500);
    }
  },
  async scheduled(controller, env) {
    await runChecks(env, controller.scheduledTime);
  },
} satisfies ExportedHandler<Env>;

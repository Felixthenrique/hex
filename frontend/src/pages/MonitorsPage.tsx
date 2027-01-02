import { useData } from '../hooks/useData';
import type { Check, Overview, State } from '../types';
import { Cat, Loading } from '../components/common';
import { count, isNumber, ms, pct, time, timestamp, validSamples } from '../lib/format';
import { Activity, ArrowUpRight, Plus, RefreshCw } from 'lucide-react';
import { MonitorList } from '../components/monitor-list';
import { ActivityDetails, Chart, Events } from '../components/history';

export function MonitorsPage() {
  const { data, error, refresh } = useData<Overview>('/overview');
  if (!data)
    return (
      <main className="main">
        <Loading error={error} />
      </main>
    );
  const active = data.incidents.filter((x) => !x.resolvedAt);
  const aggregate: State = data.down
    ? 'DOWN'
    : data.slow
      ? 'SLOW'
      : data.unknown || !data.total
        ? 'PENDING'
        : 'UP';
  const measured = data.monitors.reduce(
    (sum, m) => sum + (isNumber(m.measuredChecks) ? m.measuredChecks : 0),
    0,
  );
  const totals = data.monitors.every((m) => isNumber(m.totalChecks))
    ? data.monitors.reduce((sum, m) => sum + m.totalChecks!, 0)
    : null;
  const totalChecks = isNumber(data.totalChecks) ? data.totalChecks : totals;
  const next = data.monitors
    .filter((m) => m.monitor.enabled && timestamp(m.monitor.nextCheckAt))
    .map((m) => m.monitor.nextCheckAt!)
    .sort()[0];
  // Group real successful samples into minute buckets instead of joining unrelated services as one raw series.
  const buckets = new Map<number, { sum: number; count: number }>();
  for (const c of data.monitors.flatMap((m) => m.checks))
    if (
      isNumber(c.latencyMs) &&
      timestamp(c.checkedAt) &&
      (c.state === 'UP' || c.state === 'SLOW')
    ) {
      const key = Math.floor(Date.parse(c.checkedAt) / 60000) * 60000;
      const b = buckets.get(key) || { sum: 0, count: 0 };
      b.sum += c.latencyMs;
      b.count++;
      buckets.set(key, b);
    }
  const checks: Check[] = [...buckets.entries()]
    .sort(([a], [b]) => a - b)
    .map(([k, b]) => ({
      checkedAt: new Date(k).toISOString(),
      state: 'UP',
      latencyMs: Math.round(b.sum / b.count),
    }));
  return (
    <main className="main monitors-page watch-page">
      <header className="watch-heading">
        <div>
          <span className="watch-label">PAINEL DE MONITORAMENTO</span>
          <h1>Meus monitores</h1>
          <p>Todos os seus projetos, em boas patas.</p>
        </div>
        <div className="actions">
          <button
            className="icon-btn ops-refresh"
            aria-label="Atualizar monitores"
            onClick={refresh}
          >
            <RefreshCw size={18} />
          </button>
          <a href="#/novo" className="btn">
            <Plus size={17} /> Novo monitor
          </a>
        </div>
      </header>
      {error && (
        <p className="error" role="status">
          {error} · Últimos dados preservados. <button onClick={refresh}>Tentar novamente</button>
        </p>
      )}
      <div className="watch-overview">
        <section className="watch-scene">
          <div className="watch-scene-art">
            <Cat state={aggregate} art />
          </div>
          <div className="watch-scene-copy">
            <span className="watch-scene-kicker">
              <i className="dot" />
              {data.total} {data.total === 1 ? 'serviço' : 'serviços'} cadastrados
            </span>
            <h2>
              {aggregate === 'UP'
                ? 'Tudo em ordem!'
                : aggregate === 'DOWN'
                  ? 'Algo caiu.'
                  : aggregate === 'SLOW'
                    ? 'De olho na lentidão.'
                    : 'A Hex está verificando.'}
            </h2>
            <p>
              {active.length
                ? active.length + ' incidente(s) confirmado(s)'
                : data.down || data.slow
                  ? 'Verificando alterações de estado'
                  : 'Nenhum incidente em aberto'}{' '}
              · atualizado às {time(data.asOf)}
            </p>
            <div className="watch-state-row">
              <span>
                {count(data.online)} <small>online</small>
              </span>
              <span>
                {count(data.slow)} <small>instáveis</small>
              </span>
              <span>
                {count(data.down)} <small>offline</small>
              </span>
              {data.unknown > 0 && (
                <span>
                  {count(data.unknown)} <small>outros</small>
                </span>
              )}
            </div>
          </div>
        </section>
        <section className="watch-overview-metrics">
          <div>
            <span>Disponibilidade · 24h</span>
            <strong>{pct(data.uptime)}</strong>
            <small>{validSamples(measured)}</small>
          </div>
          <div>
            <span>Latência média · 24h</span>
            <strong>{ms(data.averageLatency)}</strong>
            <small>Respostas bem-sucedidas</small>
          </div>
          <div className="watch-next">
            <Activity size={17} />
            <span>
              Próxima checagem <b>{time(next)}</b>
            </span>
            <small>
              {totalChecks !== null ? totalChecks + ' checagens' : measured + ' amostras'} · 24h
            </small>
          </div>
        </section>
      </div>
      <MonitorList summaries={data.monitors} />
      <section className="watch-analysis">
        <div className="watch-section-title">
          <div>
            <span className="watch-label">HISTÓRICO REAL</span>
            <h2>Acompanhe as mudanças</h2>
          </div>
          <a href="#/status" className="text-link">
            Página de status <ArrowUpRight size={15} />
          </a>
        </div>
        <div className="watch-analysis-grid">
          <section className="watch-panel">
            <div className="panel-title">
              <h2>Latência média por minuto</h2>
              <span>
                {isNumber(data.averageLatency)
                  ? 'Média 24h: ' + ms(data.averageLatency)
                  : 'Sem medições'}
              </span>
            </div>
            <Chart checks={checks} />
          </section>
          <section className="watch-panel watch-incidents-preview">
            <div className="panel-title">
              <h2>Incidentes recentes</h2>
              <a href="#/incidentes">
                Ver todos <ArrowUpRight size={13} />
              </a>
            </div>
            {data.incidents.length ? (
              <Events events={data.incidents.slice(0, 4)} />
            ) : (
              <div className="watch-calm">
                <Cat state="PAUSED" art />
                <div>
                  <strong>Nenhuma ocorrência.</strong>
                  <p>As falhas confirmadas aparecerão aqui.</p>
                </div>
              </div>
            )}
          </section>
        </div>
        <ActivityDetails monitors={data.monitors} />
      </section>
    </main>
  );
}

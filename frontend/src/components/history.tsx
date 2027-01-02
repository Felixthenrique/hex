import type { Check, Incident, State, Summary } from '../types';
import { date, isNumber, ms, time, timestamp } from '../lib/format';
import { Activity, ChevronRight } from 'lucide-react';
import { StateLabel } from './common';

export function Chart({ checks, large = false }: { checks: Check[]; large?: boolean }) {
  const data = checks.filter((c) => isNumber(c.latencyMs) && timestamp(c.checkedAt));
  if (!data.length)
    return (
      <div className={'chart-empty ' + (large ? 'large' : '')}>
        <Activity size={24} />
        <span>As medições aparecerão após a primeira checagem.</span>
      </div>
    );
  const W = large ? 1000 : 620,
    H = large ? 230 : 158,
    left = 48,
    bottom = H - 22,
    top = 8,
    end = W - 8;
  const times = data.map((c) => Date.parse(c.checkedAt));
  const t0 = times[0],
    t1 = times.at(-1)!;
  const maxM = Math.max(100, Math.ceil(Math.max(...data.map((c) => c.latencyMs!)) / 100) * 100);
  const points = data.map((c, i) => ({
    x: t1 === t0 ? left + (end - left) * 0.5 : left + ((end - left) * (times[i] - t0)) / (t1 - t0),
    y: bottom - ((bottom - top) * c.latencyMs!) / maxM,
  }));
  const path = points.map((v, i) => (i ? 'L' : 'M') + v.x + ',' + v.y).join(' ');
  return (
    <svg
      className={'chart ' + (large ? 'large' : '')}
      viewBox={'0 0 ' + W + ' ' + H}
      role="img"
      aria-label="Histórico real de latência em milissegundos"
    >
      {[0, 1, 2, 3, 4].map((i) => {
        const y = top + ((bottom - top) * i) / 4;
        return (
          <g key={i}>
            <line x1={left} x2={end} y1={y} y2={y} stroke="#363634" strokeDasharray="2 4" />
            <text x="1" y={y + 4}>
              {Math.round(maxM * (1 - i / 4))} ms
            </text>
          </g>
        );
      })}
      {data.length > 1 && (
        <path d={path} fill="none" stroke="var(--red)" strokeWidth="1.8" strokeLinejoin="round" />
      )}
      {points.map((v, i) => (
        <circle key={i} cx={v.x} cy={v.y} r={data.length < 5 ? 3 : 1.5} fill="var(--red)">
          <title>
            {date(data[i].checkedAt)} · {data[i].latencyMs} ms
          </title>
        </circle>
      ))}
      <text x={left} y={H - 3}>
        {time(data[0].checkedAt)}
      </text>
      {data.length > 1 && (
        <text x={end} y={H - 3} textAnchor="end">
          {time(data.at(-1)!.checkedAt)}
        </text>
      )}
    </svg>
  );
}

export function Events({
  events,
}: {
  events: (Incident | Omit<Incident, 'id' | 'monitorId' | 'resolution'>)[];
}) {
  return events.length === 0 ? (
    <p className="empty-text">
      Nenhum incidente confirmado. São necessárias duas checagens anormais consecutivas.
    </p>
  ) : (
    <div className="events">
      {events.map((e, i) => (
        <div className="event" key={i}>
          <i className={'dot ' + (e.resolvedAt ? 'good' : e.kind === 'DOWN' ? 'bad' : 'warn')} />
          <div>
            <strong>
              {e.monitorName} · {e.kind === 'DOWN' ? 'Indisponibilidade' : 'Latência elevada'}
            </strong>
            <small>
              {e.resolvedAt
                ? 'resolution' in e && e.resolution === 'PAUSED'
                  ? 'Monitor pausado'
                  : 'Normalizado · ' + date(e.resolvedAt)
                : 'Incidente em aberto'}
            </small>
          </div>
          <time>{date(e.openedAt)}</time>
        </div>
      ))}
    </div>
  );
}

export function ActivityDetails({ monitors }: { monitors: Summary[] }) {
  const recent = monitors
    .flatMap(({ monitor, checks }) =>
      checks.filter((c) => timestamp(c.checkedAt)).map((c) => ({ ...c, monitor })),
    )
    .sort((a, b) => Date.parse(b.checkedAt) - Date.parse(a.checkedAt))
    .slice(0, 8);
  const scheduled = monitors
    .filter((s) => s.monitor.enabled && timestamp(s.monitor.nextCheckAt))
    .sort((a, b) => Date.parse(a.monitor.nextCheckAt!) - Date.parse(b.monitor.nextCheckAt!));
  return (
    <div className="overview-detail-grid">
      <section>
        <div className="section-line">
          <h2>Últimas checagens</h2>
          <span className="mini">{recent.length} registros recentes</span>
        </div>
        {recent.length ? (
          <div className="check-log">
            {recent.map((c, i) => (
              <a
                className="check-log-row"
                href={'#/monitores/' + c.monitor.id}
                key={c.monitor.id + c.checkedAt + i}
              >
                <span>
                  <strong>{c.monitor.name}</strong>
                  <small>
                    {date(c.checkedAt)}
                    {isNumber(c.httpStatus) ? ' · HTTP ' + c.httpStatus : ''}
                  </small>
                </span>
                <StateLabel state={c.state} />
                <span className="latency">{ms(c.latencyMs)}</span>
              </a>
            ))}
          </div>
        ) : (
          <p className="empty-text">Ainda não há checagens registradas.</p>
        )}
      </section>
      <section>
        <div className="section-line">
          <h2>Agenda de verificação</h2>
          <span className="mini">{scheduled.length} ativos com horário</span>
        </div>
        {scheduled.length ? (
          <div className="check-log">
            {scheduled.map(({ monitor: m }) => (
              <a className="check-log-row schedule-row" href={'#/monitores/' + m.id} key={m.id}>
                <span>
                  <strong>{m.name}</strong>
                  <small>
                    A cada {m.intervalSeconds / 60} min · última {time(m.lastCheckedAt)}
                  </small>
                </span>
                <span className="latency">
                  <strong>{time(m.nextCheckAt)}</strong>
                  <small>{date(m.nextCheckAt)}</small>
                </span>
                <ChevronRight size={15} />
              </a>
            ))}
          </div>
        ) : (
          <p className="empty-text">Nenhuma checagem futura agendada.</p>
        )}
        <div className="health-summary">
          <h3>Estado detalhado</h3>
          {(
            [
              'UP',
              'SLOW',
              'DOWN',
              'PENDING',
              'BACKOFF',
              'RESTRICTED',
              'REDIRECT',
              'BLOCKED',
              'PAUSED',
            ] as State[]
          )
            .map((state) => ({
              state,
              value: monitors.filter((m) => (m.monitor.state || 'PENDING') === state).length,
            }))
            .filter((s) => s.value > 0)
            .map(({ state, value }) => (
              <div key={state}>
                <StateLabel state={state} />
                <strong>{value}</strong>
              </div>
            ))}
          {!monitors.length && <p className="mini">Sem monitores cadastrados.</p>}
        </div>
      </section>
    </div>
  );
}

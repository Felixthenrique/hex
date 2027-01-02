import { useData } from '../hooks/useData';
import type { PublicStatus, State } from '../types';
import {
  color,
  count,
  date,
  isNumber,
  pct,
  samples,
  time,
  timestamp,
  validSamples,
} from '../lib/format';
import { Bars, Brand, Cat, StateLabel } from '../components/common';
import { RefreshCw } from 'lucide-react';
import { Events } from '../components/history';
import { Footer } from '../components/layout';

export function PublicStatusPage() {
  const { data, error, refresh } = useData<PublicStatus>('/status');
  const monitors = data?.monitors ?? [];
  const state: State = !monitors.length
    ? 'PENDING'
    : monitors.some((m) => m.state === 'DOWN')
      ? 'DOWN'
      : monitors.some((m) => m.state === 'SLOW')
        ? 'SLOW'
        : monitors.every((m) => m.state === 'UP')
          ? 'UP'
          : 'PENDING';
  const online = monitors.filter((m) => m.state === 'UP').length,
    measured = monitors.reduce(
      (sum, m) => sum + (isNumber(m.measuredChecks) ? m.measuredChecks : 0),
      0,
    );
  const reported = monitors.filter(
    (m) => isNumber(m.uptime) && isNumber(m.measuredChecks) && m.measuredChecks > 0,
  );
  const weightedSamples = reported.reduce((sum, m) => sum + m.measuredChecks, 0);
  const availability = weightedSamples
    ? reported.reduce((sum, m) => sum + m.uptime! * m.measuredChecks, 0) / weightedSamples
    : null;
  const latest = monitors
    .map((m) => m.lastCheckedAt)
    .filter((v): v is string => timestamp(v))
    .sort()
    .at(-1);
  const headline =
    state === 'UP'
      ? 'Tudo funcionando'
      : state === 'DOWN'
        ? 'Há serviços offline'
        : state === 'SLOW'
          ? 'Serviços instáveis'
          : 'Aguardando verificações';
  return (
    <div className="public status-wallboard">
      <header className="publichead">
        <Brand />
        <span className="public-live">
          <i className={'dot ' + color(state)} /> Página de status
        </span>
        <button className="icon-btn" onClick={refresh} aria-label="Atualizar status">
          <RefreshCw size={19} />
        </button>
      </header>
      <main>
        <section
          className={'status-hero wallboard-scene ' + (state === 'UP' ? 'healthy' : '')}
          aria-label="Status geral dos serviços"
        >
          <div className="status-hero-copy">
            <span className={'status-kicker ' + color(state)}>
              <i className="dot" />
              {state === 'UP'
                ? 'TODOS OS SERVIÇOS OPERACIONAIS'
                : state === 'DOWN'
                  ? 'INDISPONIBILIDADE DETECTADA'
                  : state === 'SLOW'
                    ? 'LATÊNCIA ELEVADA'
                    : 'AGUARDANDO CONFIRMAÇÃO'}
            </span>
            <h1>{headline}</h1>
            <p>
              {state === 'UP'
                ? 'A Hex está de olho. Seus serviços compartilhados estão respondendo normalmente.'
                : state === 'DOWN'
                  ? 'Um ou mais serviços compartilhados não estão respondendo normalmente.'
                  : state === 'SLOW'
                    ? 'Há respostas que ultrapassam o limite de latência definido.'
                    : 'A Hex está esperando as próximas medições para confirmar a saúde dos serviços.'}
            </p>
            <div className="hero-timestamp">
              {data ? 'Atualizado às ' + time(data.asOf) : 'Buscando o estado dos serviços…'}
            </div>
          </div>
          <div className="status-guardian">
            <Cat state={state} art />
          </div>
        </section>
        {error && (
          <p className="error" role="status">
            {error}
            {data ? ' · Últimos dados preservados.' : ''}
          </p>
        )}
        {!data ? (
          <p className="empty-text" role="status">
            {error ? 'Não foi possível carregar o status.' : 'Carregando os monitores…'}
          </p>
        ) : (
          <>
            <div
              className="status-facts wallboard-metrics"
              aria-label="Resumo das últimas 24 horas"
            >
              <div>
                <span>Serviços online</span>
                <strong className={online === monitors.length && monitors.length ? 'good' : ''}>
                  {count(online)}
                  <small> / {count(monitors.length)}</small>
                </strong>
              </div>
              <div>
                <span>Disponibilidade ponderada · 24h</span>
                <strong>{pct(availability)}</strong>
                <small>{samples(weightedSamples)} com percentual</small>
              </div>
              <div>
                <span>Amostras válidas · 24h</span>
                <strong>{measured}</strong>
                <small>Estados confirmados</small>
              </div>
              <div>
                <span>Última checagem</span>
                <strong>{time(latest)}</strong>
                <small>{date(latest)}</small>
              </div>
            </div>
            <section className="status-services">
              <div className="status-section-title">
                <div>
                  <span className="eyebrow">ACOMPANHAMENTO</span>
                  <h2>Seus serviços</h2>
                </div>
                <span className="mini">Últimas 24 horas · histórico de checagens</span>
              </div>
              {!monitors.length ? (
                <p className="empty-text">Nenhum monitor compartilhado.</p>
              ) : (
                <div className="wallboard-services">
                  {monitors.map((m, i) => (
                    <section className="service status-service" key={i}>
                      <div className="status-service-top">
                        <div>
                          <h3>{m.name}</h3>
                          <small>Última checagem: {date(m.lastCheckedAt)}</small>
                        </div>
                        <div className="status-service-right">
                          <StateLabel state={m.state} />
                          <strong>{pct(m.uptime)}</strong>
                        </div>
                      </div>
                      <Bars checks={m.checks} />
                      <div className="service-caption">
                        <span>
                          {m.checks.length}{' '}
                          {m.checks.length === 1 ? 'checagem exibida' : 'checagens exibidas'} · até
                          42 · 24h
                        </span>
                        <span>{validSamples(m.measuredChecks)}</span>
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </section>
            <section className="status-incidents">
              <div className="status-section-title">
                <div>
                  <span className="eyebrow">HISTÓRICO</span>
                  <h2>Incidentes</h2>
                </div>
                <span className="mini">
                  {data.incidents.filter((i) => !i.resolvedAt).length} em aberto
                </span>
              </div>
              <Events events={data.incidents} />
            </section>
          </>
        )}
      </main>
      <Footer publicPage />
    </div>
  );
}

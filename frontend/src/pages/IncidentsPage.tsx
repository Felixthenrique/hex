import { useData } from '../hooks/useData';
import type { Incident } from '../types';
import { useState } from 'react';
import { ArrowRight, RefreshCw, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Cat, Loading } from '../components/common';
import { count, date } from '../lib/format';

export function IncidentsPage() {
  const { data, error, refresh } = useData<Incident[]>('/incidents');
  const [filter, setFilter] = useState<'all' | 'active' | 'closed'>('all');
  const active = data?.filter((e) => !e.resolvedAt).length ?? 0,
    resolved = data?.filter((e) => !!e.resolvedAt).length ?? 0;
  const filtered =
    data?.filter(
      (e) => filter === 'all' || (filter === 'active' ? !e.resolvedAt : !!e.resolvedAt),
    ) ?? [];
  return (
    <main className="main incidents-page watch-page">
      <header className="watch-heading">
        <div>
          <span className="watch-label">HISTÓRICO DE FALHAS</span>
          <h1>Incidentes</h1>
          <p>O que aconteceu, quando começou e quando voltou ao normal.</p>
        </div>
        <button
          className="icon-btn ops-refresh"
          onClick={refresh}
          aria-label="Atualizar incidentes"
        >
          <RefreshCw size={18} />
        </button>
      </header>
      {!data ? (
        <Loading error={error} />
      ) : (
        <>
          {error && (
            <p role="status" className="error">
              {error} · Últimos dados preservados.
            </p>
          )}
          <div className="incident-scene">
            <div className="incident-scene-art">
              <Cat state={active ? 'DOWN' : 'PAUSED'} art />
            </div>
            <div className="incident-scene-copy">
              <span className="watch-label">
                {active ? 'ATENÇÃO NECESSÁRIA' : 'TUDO TRANQUILO'}
              </span>
              <h2>{active ? 'A Hex detectou uma falha.' : 'Por aqui, tudo em paz.'}</h2>
              <p>As ocorrências são confirmadas depois de duas checagens anormais consecutivas.</p>
              <div className="incident-scene-counts">
                <div>
                  <strong>{count(active)}</strong>
                  <span>Em aberto</span>
                </div>
                <div>
                  <strong>{count(resolved)}</strong>
                  <span>Encerrados</span>
                </div>
                <div>
                  <strong>{count(data.length)}</strong>
                  <span>Total registrado</span>
                </div>
              </div>
            </div>
          </div>
          <section className="incident-history">
            <div className="watch-section-title">
              <div>
                <span className="watch-label">LINHA DO TEMPO</span>
                <h2>Histórico de ocorrências</h2>
              </div>
              <div className="watch-filters">
                {(
                  [
                    ['all', 'Todos'],
                    ['active', 'Em aberto'],
                    ['closed', 'Encerrados'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    aria-pressed={filter === value}
                    className={filter === value ? 'selected' : ''}
                    onClick={() => setFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {filtered.length ? (
              <div className="incident-timeline">
                {filtered.map((e) => (
                  <article key={e.id}>
                    <div className={'timeline-marker ' + (e.resolvedAt ? 'good' : 'bad')}>
                      <TriangleAlert size={20} />
                    </div>
                    <div>
                      <span className="watch-label">{date(e.openedAt)}</span>
                      <h3>
                        {e.monitorName} ·{' '}
                        {e.kind === 'DOWN' ? 'Indisponibilidade' : 'Latência elevada'}
                      </h3>
                      <p>
                        {e.resolvedAt
                          ? e.resolution === 'PAUSED'
                            ? 'Monitor pausado'
                            : 'Normalizado · ' + date(e.resolvedAt)
                          : 'Incidente ainda em aberto'}
                      </p>
                    </div>
                    <span className={e.resolvedAt ? 'good' : 'bad'}>
                      {e.resolvedAt ? 'Encerrado' : 'Em aberto'}
                    </span>
                  </article>
                ))}
              </div>
            ) : (
              <div className="incident-empty">
                <ShieldCheck size={28} />
                <h3>
                  {data.length === 0 ? 'Nenhuma ocorrência registrada.' : 'Nada nessa seleção.'}
                </h3>
                <p>
                  {data.length === 0
                    ? 'Quando houver uma falha confirmada, você verá aqui o histórico e a recuperação.'
                    : 'Altere o filtro para consultar os outros incidentes.'}
                </p>
                <a href="#/monitores" className="text-link">
                  Voltar aos monitores <ArrowRight size={15} />
                </a>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}

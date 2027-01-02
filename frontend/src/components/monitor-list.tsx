import type { Summary } from '../types';
import { useMemo, useState } from 'react';
import { ArrowRight, ChevronRight, Plus, Search } from 'lucide-react';
import { color, ms, pct, time, validSamples } from '../lib/format';
import { Bars, MonitorIconFor, StateLabel } from './common';

export function MonitorList({ summaries }: { summaries: Summary[] }) {
  const [filter, setFilter] = useState('all'),
    [term, setTerm] = useState('');
  const filtered = useMemo(
    () =>
      summaries.filter(
        (x) =>
          (filter === 'all' ||
            x.monitor.state === filter ||
            (filter === 'other' && !['UP', 'SLOW', 'DOWN'].includes(x.monitor.state || ''))) &&
          (x.monitor.name + ' ' + x.monitor.host).toLowerCase().includes(term.trim().toLowerCase()),
      ),
    [summaries, filter, term],
  );
  return (
    <section className="monitor-directory watch-directory">
      <div className="watch-section-title">
        <div>
          <span className="watch-label">SEUS PROJETOS</span>
          <h2>
            Em monitoramento <em>{summaries.length}</em>
          </h2>
        </div>
        <div className="watch-search">
          <Search size={17} />
          <input
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Buscar monitor"
            aria-label="Buscar monitor"
          />
        </div>
      </div>
      <div className="watch-filters">
        {[
          ['all', 'Todos'],
          ['UP', 'Online'],
          ['SLOW', 'Instáveis'],
          ['DOWN', 'Offline'],
          ['other', 'Outros'],
        ].map(([v, label]) => (
          <button
            key={v}
            className={filter === v ? 'selected' : ''}
            aria-pressed={filter === v}
            onClick={() => setFilter(v)}
          >
            {label}
            <span>
              {v === 'all'
                ? summaries.length
                : summaries.filter((s) =>
                    v === 'other'
                      ? !['UP', 'SLOW', 'DOWN'].includes(s.monitor.state || '')
                      : s.monitor.state === v,
                  ).length}
            </span>
          </button>
        ))}
      </div>
      <div className="watch-cards">
        {filtered.map(({ monitor: m, checks, uptime, measuredChecks }) => (
          <article className={'watch-card watch-card-' + color(m.state)} key={m.id}>
            <a href={'#/monitores/' + m.id} className="watch-card-top">
              <div className="watch-service-icon">
                <MonitorIconFor name={m.name} />
              </div>
              <div>
                <h3>{m.name}</h3>
                <span>{m.host}</span>
              </div>
              <ChevronRight size={20} />
            </a>
            <div className="watch-card-state">
              <StateLabel state={m.state} />
              <span>{m.publicVisible ? 'Público' : 'Privado'} · HTTPS</span>
            </div>
            <div className="watch-card-numbers">
              <div>
                <span>Disponibilidade · 24h</span>
                <strong>{pct(uptime)}</strong>
              </div>
              <div>
                <span title="Tempo da requisição HEAD HTTPS até receber os cabeçalhos, medido pela instância Hex.">
                  Última resposta
                </span>
                <strong>{ms(m.latencyMs)}</strong>
              </div>
            </div>
            <div className="watch-card-history">
              <Bars checks={checks} />
              <p>
                <span>{validSamples(measuredChecks)}</span>
                <span>Última: {time(m.lastCheckedAt)}</span>
              </p>
            </div>
            <div className="watch-card-foot">
              <span>Próxima: {m.enabled ? time(m.nextCheckAt) : 'Pausado'}</span>
              <a aria-label={'Ver ' + m.name} href={'#/monitores/' + m.id}>
                Ver detalhes <ArrowRight size={15} />
              </a>
            </div>
          </article>
        ))}
        {filter === 'all' && !term.trim() && (
          <a className="watch-add-card" href="#/novo">
            <Plus size={28} />
            <strong>Novo monitor</strong>
            <span>Coloque mais um projeto sob os olhos da Hex.</span>
          </a>
        )}
      </div>
      {filtered.length === 0 && <p className="empty-text">Nenhum monitor nessa seleção.</p>}
    </section>
  );
}

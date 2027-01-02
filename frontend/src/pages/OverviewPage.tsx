import { localInstance } from '../lib/config';
import { useData } from '../hooks/useData';
import type { PublicStatus, State } from '../types';
import { color, isNumber, pct, pose, time, validSamples } from '../lib/format';
import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  Globe,
  Plus,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import { Bars, Cat, MonitorIconFor, StateLabel } from '../components/common';

export function OverviewPage() {
  const isLocal = localInstance;
  const github = 'https://github.com/Felixthenrique/hex#instalação-local';
  const { data, error } = useData<PublicStatus>('/status');
  const monitors = data?.monitors ?? [];
  const online = monitors.filter((m) => m.state === 'UP').length;
  const confirmed = !!data && !error && monitors.length > 0;
  const incidentCount = data?.incidents.filter((e) => !e.resolvedAt).length ?? 0;
  const weighted = monitors.filter((m) => isNumber(m.uptime) && m.measuredChecks > 0);
  const samplesCount = weighted.reduce((n, m) => n + m.measuredChecks, 0);
  const uptime = samplesCount
    ? weighted.reduce((n, m) => n + m.uptime! * m.measuredChecks, 0) / samplesCount
    : null;
  const [thought, setThought] = useState<'UP' | 'SLOW' | 'DOWN' | null>(null);
  useEffect(() => {
    if (
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      !('IntersectionObserver' in window)
    )
      return;
    const items = Array.from(document.querySelectorAll<HTMLElement>('.hex-story [data-reveal]'));
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach(({ target, isIntersecting, intersectionRatio }) => {
          if (intersectionRatio >= 0.12) target.classList.add('revealed');
          else if (!isIntersecting) target.classList.remove('revealed');
        }),
      { threshold: [0, 0.12], rootMargin: '0px 0px 24px 0px' },
    );
    for (const item of items) {
      item.classList.add('reveal-ready');
      observer.observe(item);
    }
    const moving = Array.from(
      document.querySelectorAll<HTMLElement>(
        '.hex-story .character-image,.hex-story .radar-sweep,.hex-story .showcase-mascot img,.hex-story .end-character img,.hex-story .story-marquee',
      ),
    );
    const motionObserver = new IntersectionObserver(
      (entries) =>
        entries.forEach(({ target, isIntersecting }) =>
          target.classList.toggle('motion-visible', isIntersecting),
        ),
      { threshold: 0 },
    );
    for (const item of moving) {
      item.classList.add('motion-ready');
      motionObserver.observe(item);
    }
    return () => {
      observer.disconnect();
      motionObserver.disconnect();
    };
  }, []);
  return (
    <main className="hex-story">
      <section className="story-hero story-container">
        <div
          className="story-character"
          aria-label="Radar do mascote Hex com demonstração interativa"
        >
          <div className="guardian-radar">
            <div className="radar-ring" aria-hidden="true" />
            <div className="radar-sweep" aria-hidden="true" />
            <div className="radar-crosshair" aria-hidden="true" />
            <div className="character-image">
              <img
                src="/brand/cat-guardian.svg"
                className={'character-pose ' + (!thought ? 'pose-visible' : '')}
                alt="Hex, gatinho com asas, chifres e tridente vermelhos"
              />
              {(['UP', 'SLOW', 'DOWN'] as State[]).map((state) => (
                <img
                  key={state}
                  src={'/brand/cat-' + pose(state) + '.svg'}
                  alt=""
                  aria-hidden="true"
                  className={'character-pose ' + (thought === state ? 'pose-visible' : '')}
                />
              ))}
            </div>
            <span className="radar-marker radar-north" aria-hidden="true">
              +
            </span>
            <span className="radar-marker radar-south" aria-hidden="true">
              +
            </span>
            <span className="radar-marker radar-east" aria-hidden="true">
              +
            </span>
            <span className="radar-marker radar-west" aria-hidden="true">
              +
            </span>
          </div>
          <div className="radar-indicators" aria-label="Explorar o que a Hex monitora">
            <button
              type="button"
              className={'radar-indicator ' + (thought === 'UP' ? 'radar-active' : '')}
              aria-pressed={thought === 'UP'}
              onPointerEnter={() => setThought('UP')}
              onPointerLeave={() => setThought(null)}
              onClick={() => setThought('UP')}
            >
              <Globe size={17} /> Online
            </button>
            <button
              type="button"
              className={'radar-indicator ' + (thought === 'SLOW' ? 'radar-active' : '')}
              aria-pressed={thought === 'SLOW'}
              onPointerEnter={() => setThought('SLOW')}
              onPointerLeave={() => setThought(null)}
              onClick={() => setThought('SLOW')}
            >
              <Activity size={17} /> Latência
            </button>
            <button
              type="button"
              className={'radar-indicator ' + (thought === 'DOWN' ? 'radar-active' : '')}
              aria-pressed={thought === 'DOWN'}
              onPointerEnter={() => setThought('DOWN')}
              onPointerLeave={() => setThought(null)}
              onClick={() => setThought('DOWN')}
            >
              <TriangleAlert size={17} /> Incidentes
            </button>
          </div>
          <p className="radar-question" aria-live="polite">
            {thought === 'UP'
              ? 'Meu site está no ar?'
              : thought === 'SLOW'
                ? 'A resposta está ficando lenta?'
                : thought === 'DOWN'
                  ? 'Quando aconteceu a última falha?'
                  : 'O que acontece com meus sites quando estou longe?'}
          </p>
        </div>
        <div className="story-intro">
          <h1>
            A <span>Hex</span> fica de olho nos seus sites.
          </h1>
          <p>
            Acompanhe a disponibilidade, o tempo de resposta e o histórico de falhas dos seus
            projetos. Sem precisar abrir cada site para saber se está tudo bem.
          </p>
          <div className="story-actions">
            <a href={isLocal ? '#/monitores' : github} className="story-primary">
              {isLocal ? 'Acessar monitores' : 'Instalar a Hex'} <ArrowRight size={17} />
            </a>
            <a
              href="#conheca"
              className="story-secondary"
              onClick={(e) => {
                e.preventDefault();
                document.getElementById('conheca')?.scrollIntoView({
                  behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
                    ? 'instant'
                    : 'smooth',
                });
              }}
            >
              Conhecer a Hex <ChevronDown size={17} />
            </a>
          </div>
        </div>
      </section>
      <section id="conheca" className="story-showcase story-container">
        <div className="section-intro" data-reveal>
          <h2>
            Conheça a <span>Hex.</span>
          </h2>
          <p>
            Um lugar para acompanhar a saúde dos seus projetos. Veja o que está acontecendo agora, e
            também o que aconteceu enquanto você estava longe.
          </p>
        </div>
        <div className="showcase-stage" data-reveal>
          <div className="showcase-preview">
            <div className="showcase-top">
              <span>
                <img src="/brand/hex-wordmark.svg" alt="Hex" />{' '}
                <span className="showcase-label">Status ao vivo</span>
              </span>
              <span
                className={
                  'showcase-live ' + (confirmed && online === monitors.length ? 'good' : 'muted')
                }
              >
                <i className="dot" /> {confirmed ? 'Dados reais' : 'Aguardando dados'}
              </span>
            </div>
            <div className="showcase-heading">
              <strong>
                {confirmed
                  ? online === monitors.length
                    ? 'Tudo em ordem.'
                    : online + ' de ' + monitors.length + ' online'
                  : 'Monitoramento dos serviços'}
              </strong>
              <small>
                {data && !error ? 'Atualizado às ' + time(data.asOf) : 'Conectando à Hex'}
              </small>
            </div>
            <div className="showcase-metrics">
              <div>
                <span>Disponibilidade · 24h</span>
                <strong>{pct(!error ? uptime : null)}</strong>
              </div>
              <div>
                <span>Serviços online</span>
                <strong className={confirmed && online === monitors.length ? 'good' : ''}>
                  {confirmed ? online : '—'}
                  <small>{confirmed ? ' / ' + monitors.length : ''}</small>
                </strong>
              </div>
              <div>
                <span>Incidentes ativos</span>
                <strong>{data && !error ? incidentCount : '—'}</strong>
              </div>
            </div>
            {error ? (
              <p className="empty-text">Não foi possível atualizar os dados agora.</p>
            ) : !data ? (
              <p className="empty-text">Carregando serviços…</p>
            ) : !monitors.length ? (
              <p className="empty-text">Nenhum serviço compartilhado.</p>
            ) : (
              monitors.slice(0, 3).map((m, i) => (
                <div className="showcase-service" key={i}>
                  <div>
                    <MonitorIconFor name={m.name} />
                    <strong>{m.name}</strong>
                    <StateLabel state={m.state} />
                  </div>
                  <Bars checks={m.checks} />
                  <div className="showcase-caption">
                    <small>Histórico das últimas checagens</small>
                    <small>{pct(m.uptime)}</small>
                  </div>
                </div>
              ))
            )}
            <a className="showcase-link" href="#/status">
              Abrir página de status <ArrowUpRight size={14} />
            </a>
          </div>
          <div className="showcase-mascot">
            <Cat state={confirmed && online === monitors.length ? 'UP' : 'SLOW'} art />
            <span>
              {confirmed && online === monitors.length
                ? 'Tudo sob controle!'
                : 'De olho nos serviços.'}
            </span>
          </div>
        </div>
      </section>
      <div className="story-paper-band">
        <div className="story-marquee" aria-hidden="true">
          <div>
            {Array.from({ length: 8 }, (_, i) => (
              <span key={i}>
                <img src="/brand/hex-wordmark-outline.svg" alt="" />
                <b>✦</b>
              </span>
            ))}
          </div>
        </div>
        <section className="story-process story-container">
          <div className="section-intro" data-reveal>
            <h2>
              Enquanto você cria,
              <br />
              <span>a Hex monitora.</span>
            </h2>
            <p>
              Uma rotina de verificação que continua mesmo quando você não está conferindo o painel.
            </p>
            <a href={isLocal ? '#/novo' : github} className="feature-link">
              {isLocal ? 'Adicionar um monitor' : 'Código e instalação'} <ArrowRight size={15} />
            </a>
          </div>
          <div className="process-steps" data-reveal>
            <article>
              <span className="process-number">01</span>
              <div className="process-pose">
                <img src="/brand/cat-guardian.svg" alt="" aria-hidden="true" />
              </div>
              <div>
                <h3>Configure o monitor</h3>
                <p>
                  Adicione um endereço HTTPS autorizado e escolha a frequência das verificações.
                </p>
              </div>
            </article>
            <article>
              <span className="process-number">02</span>
              <div className="process-pose">
                <Cat state="SLOW" art />
              </div>
              <div>
                <h3>A Hex checa</h3>
                <p>Ela consulta a resposta do serviço e registra os resultados de cada checagem.</p>
              </div>
            </article>
            <article>
              <span className="process-number">03</span>
              <div className="process-pose">
                <Cat state="UP" art />
              </div>
              <div>
                <h3>Entenda cada mudança</h3>
                <p>Veja períodos de instabilidade, indisponibilidade e recuperação no histórico.</p>
              </div>
            </article>
          </div>
        </section>
      </div>
      <section className="story-features story-container">
        <article className="feature-row" data-reveal>
          <div className="feature-description">
            <h3>
              Seu site caiu?
              <br />
              <span>Entenda quando e por quanto tempo.</span>
            </h3>
            <p>
              Não dependa da memória para entender uma falha. A Hex confirma incidentes após duas
              checagens anormais consecutivas e registra o momento em que o serviço volta ao normal.
            </p>
          </div>
          <div className="feature-incident">
            <Cat state="DOWN" art />
            <div
              className="incident-diagram"
              aria-label="Exemplo ilustrativo do fluxo de incidentes"
            >
              <div className="diagram-label">COMO UM INCIDENTE É CONFIRMADO</div>
              <div>
                <i className="signal good" />
                <span>Serviço normal</span>
                <small>Online</small>
              </div>
              <div>
                <i className="signal warn" />
                <span>Primeira falha</span>
                <small>Verificando</small>
              </div>
              <div>
                <i className="signal bad" />
                <span>Segunda falha seguida</span>
                <small>Incidente aberto</small>
              </div>
              <div>
                <i className="signal good" />
                <span>Resposta normal</span>
                <small>Recuperado</small>
              </div>
            </div>
          </div>
        </article>
        <article className="feature-row feature-reverse" data-reveal>
          <div className="feature-description">
            <h3>
              Disponibilidade.
              <br />
              <span>Um histórico de verdade.</span>
            </h3>
            <p>
              Veja a disponibilidade dos serviços durante o dia e o estado de cada checagem. Os
              intervalos sem informação não são tratados como sucesso.
            </p>
          </div>
          <div className="feature-history">
            <div className="history-top">
              <Activity size={20} />
              <span>Últimas 24 horas</span>
              <span className="history-evidence">Amostras reais</span>
            </div>
            {data && !error && monitors.length ? (
              monitors.slice(0, 3).map((m, i) => (
                <div className="history-row" key={i}>
                  <div>
                    <strong>{m.name}</strong>
                    <strong className={m.state === 'UP' ? 'good' : color(m.state)}>
                      {pct(m.uptime)}
                    </strong>
                  </div>
                  <Bars checks={m.checks} />
                  <small>{validSamples(m.measuredChecks)}</small>
                </div>
              ))
            ) : (
              <p className="empty-text">
                {error ? 'Dados indisponíveis agora.' : 'Aguardando checagens.'}
              </p>
            )}
            <a className="showcase-link" href="#/monitores">
              Ver histórico completo <ArrowUpRight size={14} />
            </a>
          </div>
        </article>
        <article className="feature-row" data-reveal>
          <div className="feature-description">
            <h3>
              Transparência.
              <br />
              <span>Sem expor seus dados.</span>
            </h3>
            <p>
              Compartilhe a página de status dos serviços que você escolher. Os endereços
              monitorados e as informações privadas ficam protegidos no painel.
            </p>
            <a className="feature-link" href="#/status">
              Ver página de status <ArrowUpRight size={15} />
            </a>
          </div>
          <div className="feature-share">
            <div className="share-route">
              <Globe size={27} />
              <strong>Público</strong>
              <small>Estado dos serviços</small>
            </div>
            <span className="share-divider" />
            <Cat state="UP" art />
            <span className="share-divider" />
            <div className="share-route private">
              <ShieldCheck size={28} />
              <strong>Privado</strong>
              <small>Detalhes do painel</small>
            </div>
          </div>
        </article>
      </section>
      <section className="story-end story-container" data-reveal>
        <div>
          <h2>
            Seu próximo projeto.
            <br />
            <span>Sob os olhos da Hex.</span>
          </h2>
          <p>
            Comece cadastrando um domínio autorizado. A Hex acompanha as verificações enquanto você
            dedica seu tempo ao que constrói.
          </p>
          <div className="end-actions">
            <a href={isLocal ? '#/novo' : github} className="story-primary">
              {isLocal ? 'Novo monitor' : 'Instalar a Hex'}{' '}
              {isLocal ? <Plus size={17} /> : <ArrowUpRight size={17} />}
            </a>
            <a href={isLocal ? '#/monitores' : '#/status'} className="story-secondary">
              {isLocal ? 'Meus monitores' : 'Ver status ao vivo'} <ArrowRight size={17} />
            </a>
          </div>
        </div>
        <div className="end-character">
          <img src="/brand/cat-offline.svg" alt="A Hex de quatro patas, com as asas abertas" />
          <span>Seus sites estão em boas patas.</span>
        </div>
      </section>
    </main>
  );
}

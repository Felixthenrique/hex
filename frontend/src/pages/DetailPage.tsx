import { useData } from '../hooks/useData';
import type { Detail, LocalVerification } from '../types';
import { useState } from 'react';
import { Guardian, Loading, Metrics, PageTitle, StateLabel } from '../components/common';
import { api } from '../lib/api';
import { ArrowLeft, Pause, Play, Settings2, ShieldCheck } from 'lucide-react';
import { color, date, isNumber, labelState, ms, pct, time, validSamples } from '../lib/format';
import { Chart, Events } from '../components/history';

export function DetailPage({ id }: { id: string }) {
  const { data, error, refresh } = useData<Detail>('/monitors/' + id);
  const [busy, setBusy] = useState(false),
    [problem, setProblem] = useState('');
  if (!data)
    return (
      <main className="main">
        <Loading error={error} />
      </main>
    );
  const { summary, history, incidents, verification } = data;
  const m = summary.monitor;
  const verify = async () => {
    setBusy(true);
    setProblem('');
    try {
      await api<LocalVerification>('/monitors/' + m.id + '/verify', { method: 'POST' });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Não foi possível verificar.');
    } finally {
      setBusy(false);
      refresh();
    }
  };
  const toggle = async () => {
    setBusy(true);
    setProblem('');
    try {
      await api('/monitors/' + m.id, {
        method: 'PATCH',
        body: JSON.stringify({
          name: m.name,
          intervalSeconds: m.intervalSeconds,
          slowMs: m.slowMs,
          enabled: !m.enabled,
          publicVisible: m.publicVisible,
        }),
      });
      refresh();
    } catch (e) {
      setProblem(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="main monitor-detail watch-page">
      <a className="back" href="#/monitores">
        <ArrowLeft size={16} /> Monitores
      </a>
      <PageTitle
        title={m.name}
        subtitle={m.url}
        action={
          <div className="actions">
            <button className="btn subtle" disabled={busy} onClick={toggle}>
              {m.enabled ? <Pause size={16} /> : <Play size={16} />}{' '}
              {m.enabled ? 'Pausar' : 'Retomar'}
            </button>
            <a className="btn" href={'#/monitores/' + m.id + '/editar'}>
              <Settings2 size={16} /> Editar
            </a>
          </div>
        }
      />
      {(error || problem) && (
        <p role="alert" className="error">
          {error || problem}
        </p>
      )}
      {verification && (
        <section className="verification-panel">
          <div>
            <ShieldCheck size={24} />
            <h2>
              {verification.verified
                ? 'Controle do destino verificado'
                : 'Verifique o controle do serviço'}
            </h2>
          </div>
          {verification.verified ? (
            <p>
              As checagens estão autorizadas enquanto o endereço e o conjunto DNS permanecerem
              iguais. Mudanças exigem uma nova verificação.
            </p>
          ) : (
            <>
              <p>
                Por segurança, a Hex não monitora endpoints privados até que você prove o controle
                do serviço. Publique este código exato em um arquivo de texto neste endereço HTTPS,
                sem redirecionamento:
              </p>
              <label>
                Endereço do arquivo
                <input
                  readOnly
                  value={verification.verificationUrl}
                  onFocus={(e) => e.currentTarget.select()}
                />
              </label>
              <label>
                Conteúdo do arquivo
                <input
                  readOnly
                  value={verification.challenge || ''}
                  onFocus={(e) => e.currentTarget.select()}
                />
              </label>
              <small>
                O certificado HTTPS precisa ser válido. Código válido até{' '}
                {date(verification.expiresAt)}. Se expirar ou o DNS mudar, a Hex gera um novo
                código.
              </small>
              <button className="btn" disabled={busy} onClick={verify}>
                <ShieldCheck size={16} /> {busy ? 'Verificando…' : 'Verificar controle'}
              </button>
            </>
          )}
        </section>
      )}
      <div className="incident-banner">
        <div>
          <strong>
            <StateLabel state={m.state} />
          </strong>
          <p>
            {m.lastCheckedAt
              ? 'Última checagem ' + date(m.lastCheckedAt)
              : 'Aguardando a primeira verificação'}{' '}
            · {isNumber(m.httpStatus) ? 'HTTP ' + m.httpStatus : 'HTTPS'}
          </p>
        </div>
        <Guardian state={m.state} subtitle={'Intervalo: ' + m.intervalSeconds + ' s'} />
      </div>
      <Metrics
        items={[
          {
            label: 'Resposta',
            value: ms(m.latencyMs),
            foot: 'Limite ' + m.slowMs + ' ms',
            className: color(m.state),
          },
          {
            label: 'Disponibilidade',
            value: pct(summary.uptime),
            foot: validSamples(summary.measuredChecks) + ' · 24h',
          },
          { label: 'Estado', value: labelState(m.state), className: color(m.state) },
          {
            label: 'Próxima checagem',
            value: m.enabled ? time(m.nextCheckAt) : 'Pausado',
            foot: m.enabled ? 'Agendada pelo worker' : '',
          },
        ]}
      />
      <div className="section-line">
        <h2>Tempo de resposta</h2>
        <span className="mini">Até 240 últimas medições · 24h</span>
      </div>
      <Chart checks={history} large />
      <div className="section-line">
        <h2>Histórico de checagens</h2>
        <span className="mini">{history.length} registros recentes</span>
      </div>
      {history.length === 0 ? (
        <p className="empty-text">Ainda não há checagens.</p>
      ) : (
        <div
          className="table-wrap"
          tabIndex={0}
          aria-label="Histórico de checagens, rolagem horizontal"
        >
          <table>
            <thead>
              <tr>
                <th>Data / hora</th>
                <th>Status</th>
                <th>HTTP</th>
                <th>Resposta</th>
                <th>Resultado</th>
              </tr>
            </thead>
            <tbody>
              {history
                .slice(-20)
                .reverse()
                .map((c, i) => (
                  <tr key={i}>
                    <td className="latency">{date(c.checkedAt)}</td>
                    <td>
                      <StateLabel state={c.state} />
                    </td>
                    <td>{c.httpStatus ?? '—'}</td>
                    <td className="latency">{ms(c.latencyMs)}</td>
                    <td>{c.reason}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="section-line">
        <h2>Incidentes</h2>
      </div>
      <Events events={incidents} />
    </main>
  );
}

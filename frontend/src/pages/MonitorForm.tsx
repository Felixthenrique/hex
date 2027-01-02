import type { Detail, Monitor } from '../types';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { intervalOptions, localInstance } from '../lib/config';
import { api } from '../lib/api';
import { ArrowLeft, Globe, ShieldCheck } from 'lucide-react';
import { Loading, PageTitle } from '../components/common';
import { useData } from '../hooks/useData';

export function MonitorForm({ monitor }: { monitor?: Monitor }) {
  const [name, setName] = useState(monitor?.name || ''),
    [url, setUrl] = useState(monitor?.url || ''),
    [interval, setIntervalSeconds] = useState(
      intervalOptions.includes(monitor?.intervalSeconds ?? 0) ? monitor!.intervalSeconds : 300,
    ),
    [slow, setSlow] = useState(monitor?.slowMs || 1000),
    [pub, setPub] = useState(monitor?.publicVisible || false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!monitor) {
      try {
        const parsed = new URL(url);
        if (
          !url.startsWith('https://') ||
          /[\s\\?#]/.test(url) ||
          parsed.protocol !== 'https:' ||
          parsed.username ||
          parsed.password ||
          parsed.hash ||
          parsed.search ||
          (!localInstance &&
            (parsed.port ||
              !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(parsed.hostname) ||
              /^\d+(?:\.\d+){3}$/.test(parsed.hostname) ||
              parsed.hostname.endsWith('.local')))
        )
          throw new Error();
      } catch {
        setError(
          localInstance
            ? 'Informe uma URL HTTPS, sem credenciais, parâmetros ou fragmentos.'
            : 'Informe uma URL HTTPS de domínio autorizado, sem IP, credenciais, portas, parâmetros ou fragmentos.',
        );
        return;
      }
    }
    setBusy(true);
    try {
      const data = await api<Monitor>(monitor ? '/monitors/' + monitor.id : '/monitors', {
        method: monitor ? 'PATCH' : 'POST',
        body: JSON.stringify({
          name,
          url,
          intervalSeconds: interval,
          slowMs: slow,
          enabled: monitor?.enabled ?? true,
          publicVisible: pub,
        }),
      });
      location.hash = '#/monitores/' + data.id;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="main monitor-form-page watch-page">
      <a className="back" href={monitor ? '#/monitores/' + monitor.id : '#/monitores'}>
        <ArrowLeft size={16} /> Voltar
      </a>
      <PageTitle
        title={monitor ? 'Editar monitor' : 'Novo monitor'}
        subtitle="A Hex verifica a resposta HTTPS do endereço no intervalo escolhido."
      />
      <div className="monitor-form-layout">
        <form className="form" onSubmit={submit}>
          <label>
            Nome
            <input
              value={name}
              required
              maxLength={80}
              placeholder="Ex.: Meu portfólio"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            URL HTTPS
            <input
              value={url}
              type="url"
              required
              maxLength={500}
              placeholder="https://meusite.dev/"
              disabled={!!monitor}
              onChange={(e) => setUrl(e.target.value)}
            />
            <small>
              {localInstance
                ? 'Cadastre qualquer URL HTTPS pública válida. Destinos IPv4 privados exigem prova de controle antes das checagens. Sem credenciais, parâmetros ou fragmentos.'
                : 'Somente domínios HTTPS previamente autorizados na configuração do proprietário. A API valida a lista. Sem IP, credenciais, portas ou parâmetros.'}
            </small>
          </label>
          <div className="form-row">
            <label>
              Intervalo da checagem
              <select value={interval} onChange={(e) => setIntervalSeconds(Number(e.target.value))}>
                <option value={300}>5 minutos</option>
                <option value={600}>10 minutos</option>
                <option value={900}>15 minutos</option>
                <option value={1800}>30 minutos</option>
                <option value={3600}>1 hora</option>
              </select>
            </label>
            <label>
              Limite de latência (ms)
              <input
                type="number"
                required
                min={100}
                max={10000}
                value={slow}
                onChange={(e) => setSlow(Number(e.target.value))}
              />
            </label>
          </div>
          <label className="check-line">
            <input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} />
            <span>
              Exibir na página de status
              <small>
                Somente nome, disponibilidade, estado e histórico. A URL não é publicada.
              </small>
            </span>
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            <button className="btn" disabled={busy}>
              {busy ? 'Salvando…' : monitor ? 'Salvar alterações' : 'Criar monitor'}
            </button>
            <a className="text-link" href={monitor ? '#/monitores/' + monitor.id : '#/monitores'}>
              Cancelar
            </a>
          </div>
        </form>
        <aside className="form-guide hex-form-scene">
          <img className="form-guide-cat" src="/brand/cat-guardian.svg" alt="" />
          <h2>Em boas patas.</h2>
          <p>
            Ao salvar, a Hex agenda as verificações do serviço. Você poderá acompanhar
            disponibilidade, latência e incidentes no painel.
          </p>
          <div>
            <ShieldCheck size={18} />{' '}
            {localInstance ? 'Rede privada exige verificação.' : 'Apenas domínios autorizados.'}
          </div>
          <div>
            <Globe size={18} /> Compartilhamento opcional.
          </div>
        </aside>
      </div>
    </main>
  );
}

export function EditPage({ id }: { id: string }) {
  const { data, error } = useData<Detail>('/monitors/' + id, false);
  return data ? (
    <MonitorForm monitor={data.summary.monitor} />
  ) : (
    <main className="main">
      <Loading error={error} />
    </main>
  );
}

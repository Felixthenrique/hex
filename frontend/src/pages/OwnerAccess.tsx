import { useState } from 'react';
import type { FormEvent } from 'react';
import { api, clearOwnerToken, ownerTokenKey } from '../lib/api';
import type { Overview } from '../types';
import { Brand, Cat, PageTitle } from '../components/common';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { installUrl } from '../lib/config';
import { Footer } from '../components/layout';

export function OwnerAccess({ onGranted }: { onGranted: () => void }) {
  const [token, setToken] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function enter(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const value = token.trim();
      await api<Overview>('/overview', {}, value);
      sessionStorage.setItem(ownerTokenKey, value);
      setToken('');
      onGranted();
    } catch (e) {
      clearOwnerToken();
      setToken('');
      setError(e instanceof Error ? e.message : 'Não foi possível acessar o painel.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="shell owner-shell operational">
      <header className="owner-header">
        <Brand />
        <div className="owner-header-links">
          <a href="#/" className="text-link">
            Visão geral
          </a>
          <a href="#/status" className="text-link">
            Status ao vivo <ArrowUpRight size={13} />
          </a>
        </div>
      </header>
      <main className="main owner-access owner-entry">
        <section className="owner-install-scene">
          <div>
            <span className="watch-label">OPEN SOURCE · SELF-HOSTED</span>
            <h1>Sua própria Hex</h1>
            <p>
              Quer acompanhar seus projetos? Instale a Hex gratuitamente no seu computador. A sua
              instância tem seus próprios monitores e não precisa de conta ou token.
            </p>
            <a href={installUrl} className="btn owner-install-button">
              Instalar a Hex <ArrowUpRight size={17} />
            </a>
            <a href="#/status" className="owner-demo-link">
              Ver demonstração ao vivo <ArrowRight size={14} />
            </a>
          </div>
          <Cat state="UP" art />
        </section>
        <section className="owner-entry-form">
          <span className="watch-label">ACESSO RESTRITO</span>
          <PageTitle
            title="Painel do proprietário"
            subtitle="Este painel pertence ao responsável por esta instância online. Visitantes não precisam entrar aqui."
          />
          <form className="form" onSubmit={enter}>
            <label>
              Token de acesso
              <input
                type="password"
                autoComplete="off"
                required
                minLength={1}
                maxLength={505}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Credencial do proprietário"
              />
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" disabled={busy} className="btn">
              {busy ? 'Verificando…' : 'Acessar painel'}
            </button>
          </form>
          <p className="mini">A credencial fica apenas nesta aba e não aparece na URL.</p>
        </section>
      </main>
      <Footer />
    </div>
  );
}

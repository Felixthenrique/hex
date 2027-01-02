import { Brand } from './common';
import { installUrl, localInstance, releaseLabel } from '../lib/config';
import { ownerToken } from '../lib/api';
import {
  Activity,
  ArrowUpRight,
  Code2,
  Globe,
  LayoutDashboard,
  Menu,
  ShieldCheck,
  TriangleAlert,
  X,
} from 'lucide-react';
import type { Route } from '../types';
import React, { useEffect, useState } from 'react';

export function Footer({
  publicPage = false,
  landing = false,
}: {
  publicPage?: boolean;
  landing?: boolean;
}) {
  if (landing)
    return (
      <footer className="landing-footer">
        <div className="landing-footer-inner">
          <div className="landing-footer-brand">
            <Brand compact />
            <p>Monitoramento de disponibilidade e incidentes dos seus projetos.</p>
          </div>
          <div>
            <h3>Hex</h3>
            <a href="#/">Visão geral</a>
            {localInstance || ownerToken() ? (
              <>
                <a href="#/monitores">Monitores</a>
                <a href="#/incidentes">Incidentes</a>
              </>
            ) : (
              <>
                <a href={installUrl}>Instalar a Hex</a>
                <a href="#/monitores">Painel do proprietário</a>
              </>
            )}
            <a href="#/status">Página de status</a>
          </div>
          <div>
            <h3>Projeto</h3>
            <a
              href="https://github.com/Felixthenrique/hex"
              target="_blank"
              rel="noreferrer noopener"
            >
              Código-fonte <ArrowUpRight size={13} />
            </a>
            <span>{releaseLabel}</span>
          </div>
        </div>
        <div className="landing-footer-bottom">
          © HEX {new Date().getFullYear()} <span>Todos os direitos reservados.</span>
        </div>
      </footer>
    );
  return (
    <footer className={publicPage ? 'public-footer' : 'hex-footer'}>
      <span>
        © HEX {new Date().getFullYear()} <span className="version-label">· {releaseLabel}</span>
      </span>
      <a href={publicPage ? (localInstance || ownerToken() ? '#/monitores' : '#/') : '#/status'}>
        {publicPage
          ? localInstance || ownerToken()
            ? 'Voltar ao painel'
            : 'Voltar ao início'
          : 'Página de status'}{' '}
        <ArrowUpRight size={13} />
      </a>
    </footer>
  );
}

export function Shell({
  route,
  children,
  onSignOut,
}: {
  route: Route;
  children: React.ReactNode;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false),
    [compact, setCompact] = useState(false);
  useEffect(() => setOpen(false), [route.page, route.id]);
  useEffect(() => {
    const update = () =>
      setCompact((previous) => (previous ? window.scrollY > 22 : window.scrollY > 82));
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  const active =
    route.page === 'detail' || route.page === 'edit' || route.page === 'new'
      ? 'monitors'
      : route.page;
  const ownerNav = localInstance || !!ownerToken();
  const nav = ownerNav
    ? [
        { page: 'overview', url: '#/', label: 'Visão geral', Icon: LayoutDashboard },
        { page: 'monitors', url: '#/monitores', label: 'Monitores', Icon: Activity },
        { page: 'incidents', url: '#/incidentes', label: 'Incidentes', Icon: TriangleAlert },
        { page: 'status', url: '#/status', label: 'Página de status', Icon: Globe },
      ]
    : [
        { page: 'overview', url: '#/', label: 'Visão geral', Icon: LayoutDashboard },
        { page: 'status', url: '#/status', label: 'Status ao vivo', Icon: Activity },
        { page: 'install', url: installUrl, label: 'Instalar a Hex', Icon: Code2 },
        { page: 'monitors', url: '#/monitores', label: 'Painel privado', Icon: ShieldCheck },
      ];
  return (
    <div className={route.page === 'overview' ? 'shell' : 'shell operational'}>
      <header
        className={'hex-topbar' + (compact ? ' is-compact' : '') + (open ? ' menu-open' : '')}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
      >
        <div className="hex-topbar-inner">
          <Brand />
          <div className="hex-meta">
            <span className="hex-release" aria-label={releaseLabel}>
              {releaseLabel}
            </span>
            {ownerToken() && (
              <button type="button" className="owner-signout" onClick={onSignOut}>
                Sair
              </button>
            )}
          </div>
          <button
            type="button"
            className="icon-btn hex-menu-toggle"
            aria-label={open ? 'Fechar menu' : 'Menu'}
            aria-expanded={open}
            aria-controls="hex-main-nav"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X size={22} /> : <Menu size={22} />}
          </button>
          <nav
            id="hex-main-nav"
            className={'hex-main-nav' + (open ? ' open' : '')}
            aria-label="Navegação principal"
          >
            {nav.map(({ page, url, label, Icon }) => (
              <a
                key={page}
                href={url}
                className={active === page ? 'active' : ''}
                aria-current={active === page ? 'page' : undefined}
                onClick={() => setOpen(false)}
              >
                <Icon size={17} />
                <span>{label}</span>
                {(page === 'status' || page === 'install') && <ArrowUpRight size={13} />}
              </a>
            ))}
          </nav>
        </div>
      </header>
      <div className="content">{children}</div>
      <Footer landing={route.page === 'overview'} />
    </div>
  );
}

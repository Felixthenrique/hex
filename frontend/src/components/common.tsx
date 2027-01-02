import type { Check, State } from '../types';
import { color, date, labelState, pose } from '../lib/format';
import React from 'react';
import { Cloud, Code2, Globe, Monitor as MonitorIcon } from 'lucide-react';

export function Cat({ state = 'UP', art = false }: { state?: State | null; art?: boolean }) {
  return (
    <img
      alt=""
      aria-hidden="true"
      src={'/brand/cat-' + pose(state) + '.svg'}
      className={'cat' + (art ? ' art' : '')}
    />
  );
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <a
      className={'brand' + (compact ? ' brand-compact' : ' brand-integrated')}
      href="#/"
      aria-label="Hex — início"
    >
      <img
        className={compact ? 'hex-wordmark' : 'hex-logo'}
        src={compact ? '/brand/hex-wordmark.svg' : '/brand/hex-logo-dark.svg'}
        alt=""
      />
    </a>
  );
}

export function StateLabel({ state }: { state: State | null | undefined }) {
  return (
    <span className={'state ' + color(state)}>
      <i className="dot" />
      {labelState(state)}
    </span>
  );
}

export function Bars({ checks }: { checks: Check[] }) {
  const recent = checks.slice(-42);
  const blanks = Array.from({ length: 42 - recent.length }, () => null);
  return (
    <div
      className="bars"
      aria-label={recent.length + ' checagens, ' + (42 - recent.length) + ' espaços sem dados'}
    >
      {[...blanks, ...recent].map((c, i) => (
        <i
          key={i}
          className={c ? color(c.state) : 'unknown'}
          title={c ? date(c.checkedAt) + ' · ' + labelState(c.state) : 'Sem checagem'}
        />
      ))}
    </div>
  );
}

export function Loading({ error }: { error?: string }) {
  return (
    <div className="empty">
      <Cat state="PENDING" art />
      <p>{error || 'Buscando os dados do monitoramento…'}</p>
    </div>
  );
}

export function PageTitle({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="title-row">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}

export function Metrics({
  items,
}: {
  items: { label: string; value: string; foot?: string; className?: string }[];
}) {
  return (
    <div className="metrics">
      {items.map((i) => (
        <div className="metric" key={i.label}>
          <label>{i.label}</label>
          <div className={'num ' + (i.className || '')}>{i.value}</div>
          {i.foot && <small>{i.foot}</small>}
        </div>
      ))}
    </div>
  );
}

export function MonitorIconFor({ name }: { name: string }) {
  return name.toLowerCase() === 'nimbo' ? (
    <Cloud size={19} />
  ) : name.toLowerCase().includes('api') ? (
    <Code2 size={19} />
  ) : name.toLowerCase().includes('portf') ? (
    <Globe size={19} />
  ) : (
    <MonitorIcon size={19} />
  );
}

export function Guardian({ state, subtitle }: { state: State | null; subtitle: string }) {
  return (
    <div className="watch">
      <Cat state={state} />
      <div>
        <b>
          {state === 'DOWN'
            ? 'Um serviço está offline.'
            : state === 'SLOW'
              ? 'A Hex está de olho.'
              : state === 'UP'
                ? 'Tudo em ordem.'
                : 'A Hex está verificando.'}
        </b>
        <span>{subtitle}</span>
      </div>
    </div>
  );
}

import type { State } from '../types';

export const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const stateLabels: Record<State, string> = {
  PENDING: 'Aguardando',
  UP: 'Online',
  SLOW: 'Instável',
  DOWN: 'Offline',
  BACKOFF: 'Limite da fonte',
  RESTRICTED: 'Restrito',
  REDIRECT: 'Redireciona',
  BLOCKED: 'Bloqueado',
  PAUSED: 'Pausado',
};

export const labelState = (s: State | null | undefined) =>
  s && Object.hasOwn(stateLabels, s) ? stateLabels[s] : stateLabels.PENDING;

export const color = (s: State | null | undefined) =>
  s === 'UP'
    ? 'good'
    : s === 'SLOW'
      ? 'warn'
      : s === 'DOWN'
        ? 'bad'
        : s === 'BACKOFF'
          ? 'warn'
          : 'muted';

export const pose = (s: State | null | undefined) =>
  s === 'UP' ? 'online' : s === 'DOWN' ? 'offline' : s === 'PAUSED' ? 'sleep' : 'slow';

export const pct = (v?: number | null) =>
  !isNumber(v)
    ? '—'
    : new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(
        v,
      ) + '%';

export const count = (v: number) => String(v).padStart(2, '0');

export const timestamp = (v?: string | null) =>
  typeof v === 'string' && Number.isFinite(Date.parse(v));

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

const timeFormat = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });

export const date = (v?: string | null) => (timestamp(v) ? dateFormat.format(new Date(v!)) : '—');

export const time = (v?: string | null) => (timestamp(v) ? timeFormat.format(new Date(v!)) : '—');

export const ms = (v?: number | null) => (isNumber(v) ? `${Math.round(v)} ms` : '—');

export const samples = (n: number) => n + ' ' + (n === 1 ? 'amostra' : 'amostras');

export const validSamples = (n: number) => samples(n) + (n === 1 ? ' válida' : ' válidas');

export type State =
  | 'PENDING'
  | 'UP'
  | 'SLOW'
  | 'DOWN'
  | 'BACKOFF'
  | 'RESTRICTED'
  | 'REDIRECT'
  | 'BLOCKED'
  | 'PAUSED';

export type Monitor = {
  id: string;
  name: string;
  url: string;
  host: string;
  intervalSeconds: number;
  slowMs: number;
  enabled: boolean;
  publicVisible: boolean;
  createdAt: string;
  nextCheckAt: string | null;
  state: State | null;
  lastCheckedAt?: string | null;
  latencyMs?: number | null;
  httpStatus?: number | null;
};

export type Check = {
  checkedAt: string;
  state: State | null;
  latencyMs?: number | null;
  httpStatus?: number | null;
  reason?: string | null;
};

export type Summary = {
  monitor: Monitor;
  checks: Check[];
  uptime?: number | null;
  measuredChecks: number;
  totalChecks?: number | null;
};

export type Incident = {
  id: string;
  monitorId: string;
  monitorName: string;
  kind: 'SLOW' | 'DOWN';
  openedAt: string;
  resolvedAt?: string | null;
  resolution?: string | null;
};

export type Overview = {
  monitors: Summary[];
  incidents: Incident[];
  total: number;
  online: number;
  slow: number;
  down: number;
  unknown: number;
  uptime?: number | null;
  averageLatency?: number | null;
  totalChecks?: number | null;
  asOf: string;
};

export type LocalVerification = {
  required: true;
  verified: boolean;
  verificationUrl: string;
  challenge?: string;
  expiresAt?: string;
};

export type Detail = {
  summary: Summary;
  history: Check[];
  incidents: Incident[];
  verification?: LocalVerification | null;
};

type PublicMonitor = {
  name: string;
  state: State | null;
  lastCheckedAt?: string | null;
  uptime?: number | null;
  measuredChecks: number;
  checks: Check[];
};

export type PublicStatus = {
  monitors: PublicMonitor[];
  incidents: Omit<Incident, 'id' | 'monitorId' | 'resolution'>[];
  asOf: string;
};

export type Route = {
  page: 'overview' | 'monitors' | 'detail' | 'new' | 'edit' | 'incidents' | 'status';
  id?: string;
};

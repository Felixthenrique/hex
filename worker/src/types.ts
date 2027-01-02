import type { CheckResult, State } from './probe.ts';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  HEX_ALLOWED_HOSTS: string;
  HEX_ORIGIN: string;
  HEX_OWNER_TOKEN?: string;
  HEX_DEVELOPMENT?: string;
  HEX_RUNTIME?: 'node-sqlite';
  HEX_LOCAL_POLICY?: LocalPolicy;
  HEX_DISCORD_WEBHOOK?: string;
}

export type MonitorRow = {
  id: string;
  name: string;
  url: string;
  host: string;
  interval_seconds: number;
  slow_ms: number;
  enabled: number;
  public_visible: number;
  revision: number;
  created_at: number;
  next_check_at: number;
  lease_token: string | null;
  current_state: State;
  last_checked_at: number | null;
  last_latency_ms: number | null;
  last_http_status: number | null;
};

export type LocalPolicy = {
  prepare(input: unknown): Promise<{ url: URL; metadata?: (id: string) => D1PreparedStatement }>;
  probe(monitor: MonitorRow): Promise<CheckResult>;
  verification(id: string): Promise<unknown>;
  verify(
    monitor: MonitorRow,
  ): Promise<{ status: number; message?: string; verification?: unknown }>;
};

export type CheckRow = {
  monitor_id: string;
  checked_at: number;
  state: State;
  latency_ms: number | null;
  http_status: number | null;
  reason: string;
};

export type IncidentRow = {
  id: string;
  monitor_id: string;
  monitor_name: string;
  kind: 'SLOW' | 'DOWN';
  opened_at: number;
  resolved_at: number | null;
  resolution: string | null;
};

export type CountRow = {
  monitor_id: string;
  total_checks: number;
  up: number;
  down: number;
  total_latency: number;
  latency_count: number;
};

export type SnapshotRow = { generated_at: number; payload: string };

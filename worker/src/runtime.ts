import packageInfo from '../../frontend/package.json' with { type: 'json' };
import type { Env } from './types.ts';

export const { version } = packageInfo;

export const localPolicy = (env: Env) =>
  env.HEX_RUNTIME === 'node-sqlite' && typeof env.HEX_LOCAL_POLICY?.prepare === 'function'
    ? env.HEX_LOCAL_POLICY
    : undefined;

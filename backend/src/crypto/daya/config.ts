// Daya configuration. Server-side only: the API key and webhook secret come
// from the environment / secrets manager and never reach the app or browser.
//
// Same environment separation as Breet (see ../config.ts): sandbox and
// production read DIFFERENT variable names, KNOCK_ENV picks which, and the key
// prefix must match the environment, so a sandbox deployment cannot run with a
// live key or the production URL. Production also needs an explicit
// confirmation variable.
import { ConfigError, fingerprint } from '../config.ts';
import type { Env } from '../provider.ts';

export const DAYA_BASE_URLS: Record<Env, string> = {
  sandbox: 'https://api.sandbox.daya.co',
  production: 'https://api.daya.co',
};

// Documented key prefixes (docs.daya.co/authentication). Legacy prefixes are
// still accepted by Daya. Legacy Pro keys ("daya_sk_" without test_/live_)
// are ambiguous and therefore refused here.
const KEY_PREFIXES: Record<Env, string[]> = {
  sandbox: ['daya_sk_test_', 'daya_stg_'],
  production: ['daya_sk_live_', 'daya_prd_'],
};

export interface DayaConfig {
  env: Env;
  baseUrl: string;
  apiKey: () => string; // a function so a rotated key is read on every call
  webhookSecrets: () => string[]; // current first, then previous (rotation window)
  /** Optional source-IP allowlist for webhooks. Empty = signature only. */
  webhookIps: string[];
  /** Daya developer_fee.percentage on funding accounts. Decimal string, "0" to "50". */
  developerFeePercent: string;
  timeoutMs: number;
  /** Daya's documented limit is 100 requests per minute per key. */
  requestsPerMinute: number;
  keyFingerprint: string;
}

export function loadDayaConfig(env: Record<string, string | undefined> = process.env): DayaConfig {
  const knockEnv = env.KNOCK_ENV ?? 'sandbox';
  if (knockEnv !== 'sandbox' && knockEnv !== 'production') throw new ConfigError('KNOCK_ENV must be sandbox or production');
  const P = knockEnv === 'production' ? 'DAYA_PRODUCTION_' : 'DAYA_SANDBOX_';
  const other: Env = knockEnv === 'production' ? 'sandbox' : 'production';

  if (knockEnv === 'production' && env.DAYA_PRODUCTION_CONFIRM !== 'i-understand-real-funds') {
    throw new ConfigError('production Daya access needs DAYA_PRODUCTION_CONFIRM=i-understand-real-funds');
  }
  const need = (k: string) => {
    const v = env[P + k];
    if (!v) throw new ConfigError(`missing ${P + k}`);
    return v;
  };
  const key = need('API_KEY');
  need('WEBHOOK_SECRET');
  if (!KEY_PREFIXES[knockEnv].some((p) => key.startsWith(p))) {
    throw new ConfigError(`${P}API_KEY does not look like a ${knockEnv} key (expected ${KEY_PREFIXES[knockEnv].join(' or ')})`);
  }
  if (KEY_PREFIXES[other].some((p) => key.startsWith(p))) throw new ConfigError(`${P}API_KEY is a ${other} key; refusing to start`);

  // Only sandbox may override the base URL (for a local mock); it can never
  // be pointed at production.
  let baseUrl = DAYA_BASE_URLS[knockEnv];
  if (knockEnv === 'sandbox' && env.DAYA_SANDBOX_BASE_URL) {
    baseUrl = env.DAYA_SANDBOX_BASE_URL.replace(/\/$/, '');
    if (baseUrl === DAYA_BASE_URLS.production) throw new ConfigError('DAYA_SANDBOX_BASE_URL points at production');
  }

  const fee = env.DAYA_DEVELOPER_FEE_PERCENT ?? '0';
  if (!/^\d{1,2}(\.\d{1,4})?$/.test(fee) || Number(fee) > 50) throw new ConfigError('DAYA_DEVELOPER_FEE_PERCENT must be a decimal from 0 to 50');

  return {
    env: knockEnv,
    baseUrl,
    apiKey: () => need('API_KEY'),
    webhookSecrets: () => [env[P + 'WEBHOOK_SECRET'], env[P + 'WEBHOOK_SECRET_PREVIOUS']].filter((s): s is string => !!s),
    webhookIps: (env[P + 'WEBHOOK_IPS'] ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    developerFeePercent: fee,
    timeoutMs: Number(env.DAYA_TIMEOUT_MS ?? 15000),
    requestsPerMinute: Number(env.DAYA_REQUESTS_PER_MINUTE ?? 90), // headroom under Daya's 100
    keyFingerprint: fingerprint(key),
  };
}

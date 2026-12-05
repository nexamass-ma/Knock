// Entry point: webhook + customer API server and background worker.
//   KNOCK_ENV, DATABASE_URL, SUPABASE_JWT_SECRET, TRUSTED_PROXIES
//   KNOCK_CRYPTO_PROVIDER = daya (default) | breet
//   Daya:  DAYA_<ENV>_API_KEY / _WEBHOOK_SECRET   (docs/DAYA_INTEGRATION.md)
//   Breet: BREET_<ENV>_APP_ID / _APP_SECRET / _WEBHOOK_SECRET / _WITHDRAWAL_PIN (docs/BREET_INTEGRATION.md, retired)
// Nothing here is deployed.
import { createDb } from '../db.ts';
import { BreetAdapter } from './breet/adapter.ts';
import { loadBreetConfig } from './config.ts';
import { DayaAdapter } from './daya/adapter.ts';
import { loadDayaConfig } from './daya/config.ts';
import { DayaCustomers, DayaOnramps, pgContactLookup } from './daya/onramp.ts';
import { createCryptoHttp } from './http.ts';
import { PgRateGate } from './ratelimit.ts';
import { Reconciler } from './reconcile.ts';
import { CryptoService } from './service.ts';
import { pgApiLogger } from './apilog.ts';
import type { CryptoProvider } from './provider.ts';

const db = createDb(process.env.DATABASE_URL ?? '');
const which = process.env.KNOCK_CRYPTO_PROVIDER ?? 'daya';
let provider: CryptoProvider;
let fingerprint: string;
let daya: DayaOnramps | undefined;
if (which === 'daya') {
  const cfg = loadDayaConfig();
  const adapter = new DayaAdapter(cfg, new PgRateGate(db, 'daya', {}, cfg.requestsPerMinute), pgApiLogger(db));
  const customers = new DayaCustomers(db, adapter, pgContactLookup(db));
  adapter.useCustomers(customers.resolve);
  daya = new DayaOnramps(db, adapter, customers);
  provider = adapter;
  fingerprint = cfg.keyFingerprint;
} else if (which === 'breet') {
  const cfg = loadBreetConfig();
  provider = new BreetAdapter(cfg, new PgRateGate(db, 'breet'), pgApiLogger(db));
  fingerprint = cfg.appIdFingerprint;
} else {
  throw new Error('KNOCK_CRYPTO_PROVIDER must be daya or breet');
}
const svc = new CryptoService({ db, provider });
if (daya) svc.onFundingAccount = daya.onFundingAccount;
await svc.assertEnvironment(fingerprint);

const server = createCryptoHttp({
  svc,
  daya,
  jwtSecret: process.env.SUPABASE_JWT_SECRET ?? '',
  trustedProxies: (process.env.TRUSTED_PROXIES ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  // Transaction authorisation is enforced by Knock's auth service (device-bound
  // key signature). Until it exists, withdrawals are refused.
  verifyTransactionAuth: async () => false,
});
server.listen(Number(process.env.PORT ?? 8080));

const every = (ms: number, fn: () => Promise<unknown>) => {
  const run = () => fn().catch((e) => console.error(JSON.stringify({ level: 'error', msg: String(e?.message ?? e) })));
  run();
  return setInterval(run, ms);
};
const reconciler = new Reconciler(db, provider);
every(2_000, () => svc.processQueue(20));
every(60_000, () => svc.withdrawalSweep());
every(5 * 60_000, () => svc.health());
every(15 * 60_000, () => svc.syncAssets());
every(60 * 60_000, () => reconciler.run('scheduled'));

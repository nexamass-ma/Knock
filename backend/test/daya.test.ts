// Daya integration tests: real Postgres (all migrations), the real DayaAdapter
// over HTTP, Knock's real webhook endpoint, and a Daya-shaped test server
// (test/daya-mock.ts) built from docs.daya.co. No real Daya account is used.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { createDb, type Db } from '../src/db.ts';
import { signTestJwt } from '../src/crypto/auth.ts';
import { ConfigError } from '../src/crypto/config.ts';
import { DayaAdapter, normalizeDeposit, truncDecimal } from '../src/crypto/daya/adapter.ts';
import { loadDayaConfig } from '../src/crypto/daya/config.ts';
import { DayaCustomers, DayaOnramps, estimateUsd, ngnDepositFee } from '../src/crypto/daya/onramp.ts';
import { createCryptoHttp } from '../src/crypto/http.ts';
import { pgApiLogger } from '../src/crypto/apilog.ts';
import { PgRateGate } from '../src/crypto/ratelimit.ts';
import { CryptoService } from '../src/crypto/service.ts';
import { DayaMock } from './daya-mock.ts';

const ADMIN = process.env.TEST_DATABASE_ADMIN_URL ?? 'postgresql://postgres@localhost:5433/postgres?host=/tmp';
const DBNAME = 'knock_daya_test';
const JWT = 'test-jwt-secret';
const KEY = 'daya_sk_test_abc123';
const WHSEC = 'whsec_daya_test';
const ENV = { KNOCK_ENV: 'sandbox', DAYA_SANDBOX_API_KEY: KEY, DAYA_SANDBOX_WEBHOOK_SECRET: WHSEC, DAYA_TIMEOUT_MS: '400', DAYA_DEVELOPER_FEE_PERCENT: '1' };

let db: Db;
let svc: CryptoService;
let daya: DayaOnramps;
let mock: DayaMock;
let http: ReturnType<typeof createCryptoHttp>;
let base = '';
const U: Record<string, string> = {};
const emails: Record<string, string> = {};

const q1 = async <T = any>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p))[0];
const bal = async (user: string, cur: string) =>
  BigInt((await q1<{ b: string }>(`select coalesce((select balance from knock.account_balances where owner_id = $1 and purpose = 'user_available' and currency = $2), 0) as b`, [user, cur])).b);
const dep = (id: string) => q1(`select * from knock.crypto_deposits where provider = 'daya' and provider_trade_id = $1`, [id]);
const api = async (user: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const r = await fetch(base + path, { method, headers: { authorization: `Bearer ${signTestJwt(user, JWT)}`, 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() as any };
};
async function deliver(opts: { duplicate?: boolean; secret?: string } = {}) {
  const s = await mock.deliver(opts);
  await svc.drain();
  return s;
}

before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`drop database if exists ${DBNAME}`);
  await admin.query(`create database ${DBNAME}`);
  await admin.end();
  const url = ADMIN.replace('/postgres?', `/${DBNAME}?`);
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const dir = new URL('../supabase/migrations/', import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) await c.query(readFileSync(new URL(f, dir), 'utf8'));
  for (const [u, tier] of [['ada', 2], ['bola', 2], ['chidi', 0], ['nomail', 2]] as const) {
    U[u] = (await c.query(`insert into knock.profiles (username, display_name, kyc_tier) values ($1, $2, $3) returning id`, [u, `${u} Test`, tier])).rows[0].id;
    if (u !== 'nomail') emails[U[u]] = `${u}@example.com`;
  }
  await c.end();

  db = createDb(url);
  const cfg = loadDayaConfig(ENV);
  mock = new DayaMock({ apiKey: KEY, webhookSecret: WHSEC, webhookUrl: '', collectionChargeNgn: 50 });
  await mock.start();
  cfg.baseUrl = mock.url;
  const adapter = new DayaAdapter(cfg, new PgRateGate(db, 'daya', {}, 1000), pgApiLogger(db), { maxRateWaitMs: 3000 });
  const customers = new DayaCustomers(db, adapter, async (id) => (emails[id] ? { email: emails[id], firstName: 'Test', lastName: 'User' } : null));
  adapter.useCustomers(customers.resolve);
  daya = new DayaOnramps(db, adapter, customers);
  svc = new CryptoService({ db, provider: adapter });
  svc.onFundingAccount = daya.onFundingAccount;
  await svc.assertEnvironment(cfg.keyFingerprint);
  http = createCryptoHttp({ svc, daya, jwtSecret: JWT, trustedProxies: [], verifyTransactionAuth: async () => true });
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  mock.o.webhookUrl = `${base}/webhooks/daya`;
  await svc.syncAssets();
});

after(async () => {
  await mock?.stop();
  await new Promise((r) => http?.close(r));
  await db?.close();
});

describe('daya configuration', () => {
  test('sandbox needs a test key, production needs a live key and confirmation', () => {
    assert.throws(() => loadDayaConfig({ ...ENV, DAYA_SANDBOX_API_KEY: 'daya_sk_live_xyz' }), ConfigError);
    assert.throws(() => loadDayaConfig({ KNOCK_ENV: 'production', DAYA_PRODUCTION_API_KEY: 'daya_sk_live_x', DAYA_PRODUCTION_WEBHOOK_SECRET: 'w' }), /CONFIRM/);
    assert.throws(() => loadDayaConfig({ KNOCK_ENV: 'production', DAYA_PRODUCTION_CONFIRM: 'i-understand-real-funds', DAYA_PRODUCTION_API_KEY: 'daya_sk_test_x', DAYA_PRODUCTION_WEBHOOK_SECRET: 'w' }), ConfigError);
    const prod = loadDayaConfig({ KNOCK_ENV: 'production', DAYA_PRODUCTION_CONFIRM: 'i-understand-real-funds', DAYA_PRODUCTION_API_KEY: 'daya_sk_live_x', DAYA_PRODUCTION_WEBHOOK_SECRET: 'w', DAYA_SANDBOX_BASE_URL: 'http://evil' });
    assert.equal(prod.baseUrl, 'https://api.daya.co'); // the override is sandbox-only
    assert.equal(loadDayaConfig({ ...ENV, DAYA_SANDBOX_BASE_URL: undefined }).baseUrl, 'https://api.sandbox.daya.co');
    assert.throws(() => loadDayaConfig({ ...ENV, DAYA_SANDBOX_BASE_URL: 'https://api.daya.co' }), /production/);
    assert.throws(() => loadDayaConfig({ ...ENV, DAYA_DEVELOPER_FEE_PERCENT: '51' }), ConfigError);
    // Sandbox never reads production variables.
    assert.throws(() => loadDayaConfig({ KNOCK_ENV: 'sandbox', DAYA_PRODUCTION_API_KEY: 'daya_sk_live_x', DAYA_PRODUCTION_WEBHOOK_SECRET: 'w' }), /DAYA_SANDBOX_API_KEY/);
  });

  test('the API key is sent as X-Api-Key and never logged', async () => {
    const r = mock.requests.find((x) => x.path === '/v1/fees')!;
    assert.equal(r.headers['x-api-key'], KEY);
    const logs = JSON.stringify(await db.query('select * from knock.provider_api_logs'));
    assert.ok(!logs.includes(KEY) && !logs.includes(WHSEC));
  });
});

describe('daya assets and live data', () => {
  test('assets come from /v1/supported-chains, direction-aware, stablecoins only', async () => {
    const rows = await db.query<any>(`select asset_id, symbol, network, deposit_enabled, withdraw_enabled, withdrawal_fee from knock.provider_asset_configurations where provider = 'daya' order by 1`);
    const r = Object.fromEntries(rows.map((x) => [x.asset_id, x]));
    assert.equal(r.USDC_ETHEREUM.deposit_enabled, true);
    assert.equal(r.USDC_ETHEREUM.withdraw_enabled, true);
    assert.equal(r.USDC_ETHEREUM.withdrawal_fee, '0.20'); // ethereum_fee from /v1/fees
    assert.equal(r.USDT_ETHEREUM.withdraw_enabled, false);
    assert.equal(r.USDC_BASE.deposit_enabled, false);
  });

  test('customer API exposes live chains, fees, quotes and bank lookup', async () => {
    const chains = await api(U.ada, 'GET', '/v1/crypto/chains');
    assert.equal(chains.status, 200);
    assert.equal(chains.body.chains[0].chain, 'ETHEREUM');
    const fees = await api(U.ada, 'GET', '/v1/crypto/fees');
    assert.equal(fees.body.fees.ngn.deposit_fee_percent, '1.0000');
    const q = await api(U.ada, 'GET', '/v1/crypto/onramps/quote?amount_ngn=150000&asset=USDC');
    assert.equal(q.status, 200);
    assert.equal(q.body.quote.daya_deposit_fee_ngn, '100.00'); // 1% capped at NGN 100
    assert.equal(q.body.quote.estimated_credit_usd, '99.93');
    assert.equal(q.body.quote.is_estimate, true);
    const off = await api(U.ada, 'GET', '/v1/crypto/offramps/quote?amount=100&asset=USDC&chain=ethereum');
    assert.equal(off.status, 200);
    assert.equal(off.body.quote.side, 'SELL');
    assert.equal(mock.requests.findLast((x) => x.path === '/v1/quotes')!.body.developer_fee.percentage, '1');
    const ok = await api(U.ada, 'POST', '/v1/banks/resolve', { account_number: '0690000031', bank_code: '044' });
    assert.equal(ok.body.account.accountName, 'DAYA SANDBOX TEST ACCOUNT');
    const bad = await api(U.ada, 'POST', '/v1/banks/resolve', { account_number: '0690000032', bank_code: '044' });
    assert.equal(bad.status, 422);
  });

  test('fee and estimate maths use exact decimals', () => {
    assert.equal(ngnDepositFee({ ngn: { deposit_fee_percent: '1.0000', deposit_fee_cap: { amount: '100.00' } } }, '5000'), '50.00');
    assert.equal(ngnDepositFee({ ngn: { deposit_fee_percent: '1.0000', deposit_fee_cap: { amount: '100.00' } } }, '50000'), '100.00');
    assert.equal(estimateUsd('150000', '100.00', '1500.00000000'), '99.93');
    assert.equal(truncDecimal('99.833333', 2), '99.83');
    assert.equal(truncDecimal('12.4500', 2), '12.45');
  });
});

describe('daya crypto deposits', () => {
  let addr: any;
  test('a deposit address is a permanent crypto funding account settling to Knock\'s balance', async () => {
    const r = await api(U.ada, 'POST', '/v1/crypto/addresses', { asset_id: 'USDC_ETHEREUM' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    addr = r.body.address;
    assert.match(addr.address, /^0x[0-9a-f]{40}$/);
    const req = mock.requests.findLast((x) => x.path === '/v1/funding-accounts' && x.method === 'POST')!;
    assert.equal(req.body.type, 'PERMANENT');
    assert.equal(req.body.rail, 'CRYPTO_ADDRESS');
    assert.deepEqual(req.body.settlement_destination, { type: 'INTERNAL_BALANCE' });
    assert.equal(req.body.developer_fee.percentage, '1');
    assert.ok(req.headers['x-idempotency-key']);
    // One Daya customer per Knock user.
    assert.equal((await q1(`select count(*)::int n from knock.provider_customers where user_id = $1`, [U.ada])).n, 1);
    assert.equal(mock.customers.size, 1);
  });

  test('a user without an email cannot be set up with Daya', async () => {
    const r = await api(U.nomail, 'POST', '/v1/crypto/addresses', { asset_id: 'USDC_ETHEREUM' });
    assert.equal(r.status, 422);
    assert.equal(r.body.error, 'profile_incomplete');
  });

  test('webhooks need a valid HMAC signature over the raw body', async () => {
    mock.outbox = [];
    mock.emit('deposit.received', { id: '00000000-0000-0000-0000-000000000001' });
    assert.deepEqual(await mock.deliver({ secret: 'wrong' }), [401]);
    const raw = JSON.stringify({ event: 'x', id: 'e1', data: {} });
    const none = await fetch(`${base}/webhooks/daya`, { method: 'POST', body: raw });
    assert.equal(none.status, 401);
    const rej = await q1(`select count(*)::int n from knock.webhook_events where provider = 'daya' and status = 'rejected'`);
    assert.equal(rej.n, 2);
  });

  test('completed deposit credits customer_amount once, even when delivered twice', async () => {
    const fa = mock.fundingAccounts.get(addr.provider_address_id ?? [...mock.fundingAccounts.keys()][0])!;
    const before = await bal(U.ada, 'USD');
    const d = mock.simulate(fa, 'COMPLETED', { amount: '12.50' });
    const statuses = await deliver({ duplicate: true });
    assert.ok(statuses.every((s) => s === 200));
    const row = await dep(d.id);
    assert.equal(row.status, 'completed');
    // settled 12.4500 USD, 1% developer fee 0.1245 -> customer_amount 12.325500 -> 12.32 credited
    assert.equal(row.amount_credited, '12.32');
    assert.equal((await bal(U.ada, 'USD')) - before, 1232n);
  });

  test('webhook says completed but Daya still shows processing: no credit until confirmed', async () => {
    const fa = [...mock.fundingAccounts.values()][0];
    const before = await bal(U.ada, 'USD');
    const d = mock.simulate(fa, 'PROCESSING');
    mock.emit('deposit.completed', { ...d, status: 'COMPLETED', settlement_status: 'COMPLETED' }); // forged ordering
    await deliver();
    assert.equal((await dep(d.id)).status, 'pending');
    assert.equal(await bal(U.ada, 'USD'), before);
    const ev = await q1(`select status from knock.webhook_events where provider = 'daya' and event_type = 'deposit.completed' order by received_at desc limit 1`);
    assert.equal(ev.status, 'retrying');
  });

  test('requires_review holds the deposit, raises a risk flag and credits nothing', async () => {
    const fa = [...mock.fundingAccounts.values()][0];
    const before = await bal(U.ada, 'USD');
    const d = mock.simulate(fa, 'REQUIRES_REVIEW');
    await deliver();
    const row = await dep(d.id);
    assert.equal(row.status, 'under_review');
    assert.equal(await bal(U.ada, 'USD'), before);
    assert.ok(await q1(`select 1 from knock.risk_flags where subject_id = $1`, [row.id]));
  });

  test('a deposit Daya settled somewhere else is never credited to the Knock wallet', async () => {
    const n = normalizeDeposit({ id: 'x', status: 'COMPLETED', settlement_status: 'COMPLETED', settlement_mode: 'NGN_PAYOUT', customer_amount: { amount: '16800.00', currency: 'NGN' } }, null);
    assert.equal(n.status, 'under_review');
  });

  test('a reversed deposit is stopped for staff, never auto-debited', async () => {
    const fa = [...mock.fundingAccounts.values()][0];
    const d = mock.simulate(fa, 'COMPLETED');
    await deliver();
    const credited = await bal(U.ada, 'USD');
    mock.advance(d.id, 'REVERSED');
    await deliver();
    assert.equal(await bal(U.ada, 'USD'), credited);
    const ev = await q1(`select status, last_error from knock.webhook_events where provider = 'daya' and event_type = 'deposit.reversed'`);
    assert.equal(ev.status, 'failed');
    assert.match(ev.last_error, /deposit_reversed/);
  });

  test('a pending address is filled in by the funding_account.active webhook', async () => {
    mock.pendingAddresses = true;
    const r = await api(U.bola, 'POST', '/v1/crypto/addresses', { asset_id: 'USDC_ETHEREUM' });
    mock.pendingAddresses = false;
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const fa = [...mock.fundingAccounts.values()].find((x) => x.status === 'PENDING')!;
    Object.assign(fa, { status: 'ACTIVE', instructions: [{ type: 'CRYPTO_ADDRESS', status: 'ACTIVE', address: '0x' + 'b'.repeat(40), chain: 'ETHEREUM' }] });
    mock.outbox = [];
    mock.emit('funding_account.active', fa);
    await deliver();
    const row = await q1(`select address, status from knock.provider_wallet_addresses where provider = 'daya' and provider_address_id = $1`, [fa.id]);
    assert.equal(row.address, '0x' + 'b'.repeat(40));
    assert.equal(row.status, 'active');
  });
});

describe('daya naira onramp', () => {
  let onramp: any;
  const key = 'onramp-key-ada-0000000001';

  test('needs KYC and an Idempotency-Key', async () => {
    assert.equal((await api(U.chidi, 'POST', '/v1/crypto/onramps', { amount_ngn: 50000, asset: 'USDC' }, { 'idempotency-key': 'k-chidi-000000000001' })).status, 403);
    assert.equal((await api(U.ada, 'POST', '/v1/crypto/onramps', { amount_ngn: 50000, asset: 'USDC' })).status, 400);
    assert.equal((await api(U.ada, 'POST', '/v1/crypto/onramps', { amount_ngn: 500, asset: 'USDC' }, { 'idempotency-key': 'k-ada-small-0000000001' })).status, 422); // below min_deposit_ngn
  });

  test('shows Daya\'s exact response amount, not the requested amount', async () => {
    const r = await api(U.ada, 'POST', '/v1/crypto/onramps', { amount_ngn: 50000, asset: 'USDC' }, { 'idempotency-key': key });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    onramp = r.body.onramp;
    assert.equal(onramp.status, 'awaiting_payment');
    assert.equal(onramp.requested_amount_ngn, '50000.00');
    assert.equal(onramp.pay_amount_ngn, '50050.00'); // includes the provider collection charge
    assert.equal(onramp.bank.bank_name, 'Wema Bank');
    assert.ok(onramp.expires_at);
    const req = mock.requests.findLast((x) => x.path === '/v1/funding-accounts' && x.method === 'POST')!;
    assert.equal(req.body.type, 'TEMPORARY');
    assert.equal(req.body.rail, 'NGN_VIRTUAL_ACCOUNT');
    assert.equal(req.body.amount, 50000);
    assert.equal(req.body.settlement_destination.type, 'INTERNAL_BALANCE');
    assert.ok(mock.rates.has(req.body.settlement_destination.rate_id), 'a fresh BUY rate_id is bound');
  });

  test('the same Idempotency-Key returns the same onramp', async () => {
    const n = mock.fundingAccounts.size;
    const r = await api(U.ada, 'POST', '/v1/crypto/onramps', { amount_ngn: 50000, asset: 'USDC' }, { 'idempotency-key': key });
    assert.equal(r.body.onramp.id, onramp.id);
    assert.equal(mock.fundingAccounts.size, n);
  });

  test('a lost create response is resent with the same key and creates one account', async () => {
    const n = mock.fundingAccounts.size;
    // Daya creates the account but the response is lost, then the two retries fail too.
    mock.fault('POST /v1/funding-accounts', { status: 504, acceptThenFail: true });
    mock.fault('POST /v1/funding-accounts', { status: 502 });
    mock.fault('POST /v1/funding-accounts', { status: 502 });
    const r1 = await api(U.bola, 'POST', '/v1/crypto/onramps', { amount_ngn: 20000, asset: 'USDT' }, { 'idempotency-key': 'k-bola-onramp-000000001' });
    assert.equal(r1.status, 503);
    const r2 = await api(U.bola, 'POST', '/v1/crypto/onramps', { amount_ngn: 20000, asset: 'USDT' }, { 'idempotency-key': 'k-bola-onramp-000000001' });
    assert.equal(r2.status, 200, JSON.stringify(r2.body));
    assert.equal(r2.body.onramp.pay_amount_ngn, '20050.00');
    assert.equal(mock.fundingAccounts.size, n + 1);
  });

  test('payment credits the customer\'s USD wallet from the verified deposit', async () => {
    const before = await bal(U.ada, 'USD');
    const [fid] = await db.query<any>(`select provider_funding_account_id f from knock.provider_onramps where id = $1`, [onramp.id]);
    mock.simulate(mock.fundingAccounts.get(fid.f)!, 'COMPLETED');
    await deliver();
    // (50050 - 100) / 1500 = 33.300000 USD; 1% developer fee -> 32.967 -> 32.96
    assert.equal((await bal(U.ada, 'USD')) - before, 3296n);
    const r = await api(U.ada, 'GET', `/v1/crypto/onramps/${onramp.id}`);
    assert.equal(r.body.onramp.status, 'completed');
    assert.equal(r.body.onramp.credited.amount_minor, '3296');
    assert.equal(r.body.onramp.pay_amount_ngn, null); // payment details are hidden once paid
  });

  test('another user cannot read the onramp', async () => {
    assert.equal((await api(U.bola, 'GET', `/v1/crypto/onramps/${onramp.id}`)).status, 404);
  });
});

describe('daya crypto sends (transfers)', () => {
  const dest = '0x' + 'c'.repeat(40);
  before(async () => {
    // Ada has a deposit under review, which pauses her withdrawals; fund Bola instead.
    const fa = [...mock.fundingAccounts.values()].find((x) => x.instructions?.[0]?.address === '0x' + 'b'.repeat(40))!;
    mock.simulate(fa, 'COMPLETED', { amount: '20.00' });
    await deliver();
  });

  test('a send is a USD transfer to a crypto address with our reference and idempotency key', async () => {
    const before = await bal(U.bola, 'USD');
    const w = await svc.createWithdrawal(U.bola, 'k-ada-daya-send-000001', { kind: 'crypto', currency: 'USD', amount_minor: '500', asset: 'USDC', network: 'ETHEREUM', destination_address: dest } as any);
    assert.equal(w.status, 'Withdrawal Submitted');
    const req = mock.requests.findLast((x) => x.path === '/v1/transfers' && x.method === 'POST')!;
    assert.equal(req.body.amount, '5.00');
    assert.deepEqual(req.body.destination, { type: 'CRYPTO_ADDRESS', crypto_address: { asset: 'USDC', chain: 'ETHEREUM', address: dest } });
    const row = await q1(`select * from knock.provider_withdrawals where idempotency_key = 'k-ada-daya-send-000001'`);
    assert.equal(req.body.reference, row.knock_reference);
    assert.equal(req.headers['idempotency-key'], row.knock_reference);
    assert.equal(before - (await bal(U.bola, 'USD')), 500n);
    mock.settleTransfer(row.provider_withdrawal_id, 'SETTLED');
    await deliver();
    assert.equal((await q1(`select status from knock.provider_withdrawals where id = $1`, [row.id])).status, 'completed');
  });

  test('a failed transfer releases the reservation', async () => {
    const before = await bal(U.bola, 'USD');
    await svc.createWithdrawal(U.bola, 'k-ada-daya-send-000002', { kind: 'crypto', currency: 'USD', amount_minor: '300', asset: 'USDC', network: 'ETHEREUM', destination_address: dest } as any);
    const row = await q1(`select * from knock.provider_withdrawals where idempotency_key = 'k-ada-daya-send-000002'`);
    mock.settleTransfer(row.provider_withdrawal_id, 'FAILED');
    await deliver();
    assert.equal((await q1(`select status from knock.provider_withdrawals where id = $1`, [row.id])).status, 'rejected');
    assert.equal(await bal(U.bola, 'USD'), before);
  });

  test('a badly formatted address is refused before anything is reserved', async () => {
    await assert.rejects(svc.createWithdrawal(U.bola, 'k-ada-daya-send-000003', { kind: 'crypto', currency: 'USD', amount_minor: '300', asset: 'USDC', network: 'ETHEREUM', destination_address: 'TNotAnEthAddress' } as any), /not valid/);
  });
});

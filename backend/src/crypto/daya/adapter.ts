// Daya adapter: the ONLY code that talks to api.daya.co / api.sandbox.daya.co.
//
// Field names follow docs.daya.co as read on 2026-12-05 (Business API, not
// Pro/Coins/Stocks). Where the docs were silent (full deposit and transfer
// status enums, funding-account list filters, customer lookup by email) the
// parser accepts the documented values plus the obvious candidates, and the
// gaps are listed in docs/DAYA_INTEGRATION.md for confirmation in sandbox.
//
// Knock's model with Daya:
//   * Crypto deposits: one PERMANENT CRYPTO_ADDRESS funding account per
//     customer, asset and chain, settling to INTERNAL_BALANCE (Knock's Daya
//     USD balance). Knock credits the customer's USD wallet in its own ledger
//     with the deposit's customer_amount.
//   * Buying with naira (onramp): a TEMPORARY NGN_VIRTUAL_ACCOUNT funding
//     account at a locked BUY rate, also settling to INTERNAL_BALANCE (see
//     onramp.ts). Same crediting path.
//   * Crypto sends: POST /v1/transfers (USD -> CRYPTO_ADDRESS) with our
//     reference, so an uncertain submission can be found again by reference.
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { ApiLogger } from '../breet/adapter.ts';
import { dec, isoTime, int, parseExact, str } from '../json.ts';
import type {
  BankWithdrawalRequest, CryptoProvider, CryptoWithdrawalRequest, DepositStatus, EnvelopeMeta, GeneratedAddress,
  NetworkFeeEstimate, Page, ProviderAsset, ProviderDeposit, ProviderErrorCode, ProviderEvent, ProviderWithdrawal,
  SubmitOutcome, WithdrawalStatus,
} from '../provider.ts';
import { ProviderError } from '../provider.ts';
import type { RateGate } from '../ratelimit.ts';
import type { DayaConfig } from './config.ts';

interface Call {
  method: 'GET' | 'POST' | 'PATCH';
  path: string;
  route: string; // templated, for logs
  body?: Record<string, unknown>;
  query?: Record<string, string | number | undefined>;
  idempotencyKey?: string;
  financial?: boolean; // one attempt only
}

/** Resolves a Knock user id to that user's Daya customer id (creating it if needed). */
export type CustomerResolver = (userId: string) => Promise<string>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const backoff = (attempt: number) => Math.min(4000, 250 * 2 ** attempt) + Math.floor(Math.random() * 100);
const STABLE = new Set(['USDC', 'USDT']);

function classify(status: number, code: string): ProviderErrorCode {
  if (code === 'INSUFFICIENT_BALANCE' || code === 'INSUFFICIENT_FUNDS') return 'insufficient_provider_balance';
  if (code === 'PROVIDER_UNAVAILABLE' || code === 'APP_PAUSED') return 'capacity';
  if (code === 'VALIDATION_FAILED') return 'validation';
  if (status === 400) return 'bad_request';
  if (status === 401) return 'auth_failed';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 422) return 'validation';
  if (status === 429) return 'rate_limited';
  return 'server_error';
}

/** Asset ids Knock stores: "USDC_BASE". */
export const assetIdOf = (symbol: string, chain: string) => `${symbol.toUpperCase()}_${chain.toUpperCase()}`;
export function splitAssetId(assetId: string): { symbol: string; chain: string } {
  const i = assetId.indexOf('_');
  if (i <= 0) throw new ProviderError('validation', `unknown asset id ${assetId}`);
  return { symbol: assetId.slice(0, i).toUpperCase(), chain: assetId.slice(i + 1).toUpperCase() };
}

/**
 * Truncate a decimal string to `dp` places without floating point. Daya
 * reports amounts such as "99.833333" USD; Knock's ledger holds cents. The
 * sub-cent remainder stays in Knock's Daya balance (reported by the
 * reconciliation job, never credited to anyone twice).
 */
export function truncDecimal(s: string, dp: number): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) throw new ProviderError('validation', `not a decimal: ${s}`);
  const frac = (m[3] ?? '').slice(0, dp).replace(/0+$/, '');
  return m[1] + m[2] + (frac ? '.' + frac : '');
}

// Wallet credit currency. INTERNAL_BALANCE is Daya's USD balance; stablecoin
// labels on it are the same dollars.
const creditCurrency = (c: string | null) => (c && STABLE.has(c.toUpperCase()) ? 'USD' : c?.toUpperCase() ?? null);

const ADDRESS_FORMATS: Record<string, RegExp> = {
  ETHEREUM: /^0x[0-9a-fA-F]{40}$/, BASE: /^0x[0-9a-fA-F]{40}$/, BSC: /^0x[0-9a-fA-F]{40}$/, POLYGON: /^0x[0-9a-fA-F]{40}$/,
  CELO: /^0x[0-9a-fA-F]{40}$/, TEMPO: /^0x[0-9a-fA-F]{40}$/,
  SOLANA: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/,
  TRON: /^T[1-9A-HJ-NP-Za-km-z]{33}$/,
  APTOS: /^0x[0-9a-fA-F]{1,64}$/,
  SUI: /^0x[0-9a-fA-F]{64}$/,
};

export class DayaAdapter implements CryptoProvider {
  readonly name = 'daya';
  readonly env;
  private cfg: DayaConfig;
  private gate: RateGate;
  private log: ApiLogger;
  private fetchImpl: typeof fetch;
  private maxRateWaitMs: number;
  private customers: CustomerResolver | null = null;

  constructor(cfg: DayaConfig, gate: RateGate, log: ApiLogger, opts: { fetch?: typeof fetch; maxRateWaitMs?: number } = {}) {
    this.cfg = cfg;
    this.env = cfg.env;
    this.gate = gate;
    this.log = log;
    this.fetchImpl = opts.fetch ?? fetch;
    this.maxRateWaitMs = opts.maxRateWaitMs ?? 65_000;
  }

  /** Wire the Knock-user -> Daya-customer lookup (see onramp.ts DayaCustomers). */
  useCustomers(resolver: CustomerResolver) {
    this.customers = resolver;
  }

  private async customerFor(userId: string) {
    if (!this.customers) throw new ProviderError('validation', 'Daya customer resolver is not configured');
    return this.customers(userId);
  }

  // -------------------------------------------------------------------------
  // Transport

  private async request(c: Call): Promise<{ status: number; body: any }> {
    // Reads retry; writes are retried only when they carry an idempotency key
    // and are not financial (Daya replays the original result for the same key).
    const attempts = c.financial ? 1 : c.method === 'GET' || c.idempotencyKey ? 3 : 1;
    let last: ProviderError | null = null;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      let waited = 0;
      for (;;) {
        const w = await this.gate.take('*'); // Daya's limit is per key, across routes
        if (w === 0) break;
        if (waited + w > this.maxRateWaitMs) throw new ProviderError('rate_limited', 'Daya rate limit', 429, Math.ceil(w / 1000));
        await sleep(w);
        waited += w;
      }
      const correlationId = randomUUID();
      const url = new URL(this.cfg.baseUrl.replace(/\/$/, '') + c.path);
      for (const [k, v] of Object.entries(c.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
      const headers: Record<string, string> = { accept: 'application/json', 'X-Api-Key': this.cfg.apiKey(), 'x-request-id': correlationId };
      if (c.body) headers['content-type'] = 'application/json';
      if (c.idempotencyKey) {
        headers['X-Idempotency-Key'] = c.idempotencyKey;
        headers['Idempotency-Key'] = c.idempotencyKey; // transfers document this name, with X- as fallback
      }
      const started = Date.now();
      let res: Response;
      let text: string;
      try {
        res = await this.fetchImpl(url, { method: c.method, headers, body: c.body ? JSON.stringify(c.body) : undefined, signal: AbortSignal.timeout(this.cfg.timeoutMs) });
        text = await res.text();
      } catch (e) {
        const timeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
        await this.log({ provider: this.name, environment: this.env, correlationId, method: c.method, route: c.route, httpStatus: null,
          outcome: timeout ? 'timeout' : 'network_error', durationMs: Date.now() - started, errorMessage: timeout ? 'timeout' : String((e as Error).message ?? e).slice(0, 200) });
        last = new ProviderError(timeout ? 'timeout' : 'network_error', timeout ? 'Daya timed out' : 'Daya unreachable');
        if (attempt < attempts) { await sleep(backoff(attempt)); continue; }
        throw last;
      }
      let body: any = null;
      try { body = text ? parseExact(text) : null; } catch { body = null; }
      const ok = res.status >= 200 && res.status < 300;
      const errCode = typeof body?.error?.code === 'string' ? body.error.code : '';
      const message = typeof body?.error?.message === 'string' ? body.error.message : '';
      const requestId = typeof body?.error?.request_id === 'string' ? body.error.request_id : null;
      const retryAfterS = int(res.headers.get('retry-after'));
      await this.log({ provider: this.name, environment: this.env, correlationId, method: c.method, route: c.route, httpStatus: res.status,
        outcome: ok ? 'ok' : res.status === 429 ? 'rate_limited' : res.status >= 500 ? 'server_error' : 'client_error',
        durationMs: Date.now() - started, retryAfterS,
        errorMessage: ok ? null : [errCode, message, requestId && `request_id=${requestId}`].filter(Boolean).join(' ').slice(0, 300) || null });
      if (ok) return { status: res.status, body };

      if (res.status === 429) {
        const wait = retryAfterS ?? 60;
        await this.gate.pause('*', wait);
        last = new ProviderError('rate_limited', 'Daya rate limit', 429, wait);
        if (attempt < attempts) continue;
        throw last;
      }
      last = new ProviderError(classify(res.status, errCode), `${errCode || 'HTTP ' + res.status}: ${message}`.trim(), res.status, retryAfterS);
      if (res.status >= 500 && attempt < attempts) { await sleep(backoff(attempt)); continue; }
      throw last;
    }
    throw last ?? new ProviderError('server_error', 'request failed');
  }

  private async get(path: string, route: string, query?: Call['query']) {
    return (await this.request({ method: 'GET', path, route, query })).body;
  }

  // -------------------------------------------------------------------------
  // Daya-specific reads used by the onramp/quote API

  /** GET /v1/supported-chains: the live chain/token matrix. Never hard-code it. */
  async supportedChains(): Promise<any[]> {
    const b = await this.get('/v1/supported-chains', 'GET /v1/supported-chains');
    return Array.isArray(b?.data) ? b.data : [];
  }

  /** GET /v1/fees: the current fee schedule. */
  async fees(): Promise<any> {
    return this.get('/v1/fees', 'GET /v1/fees');
  }

  /** GET /v1/rates: a firm quote with rate_id and expiry. */
  async rate(side: 'BUY' | 'SELL', to: 'USDC' | 'USDT' | 'USD') {
    const b = await this.get('/v1/rates', 'GET /v1/rates', { from: 'NGN', to, side });
    if (!b?.rate_id) throw new ProviderError('server_error', 'rate response without rate_id');
    return {
      rateId: String(b.rate_id), side: String(b.side ?? side), to: String(b.to ?? to), rate: dec(b.rate), inverseRate: dec(b.inverse_rate),
      feeBps: int(b.fee_bps), minDepositNgn: dec(b.min_deposit_ngn), createdAt: isoTime(b.created_at), expiresAt: isoTime(b.expires_at), raw: b,
    };
  }

  /** POST /v1/quotes: a preview of the net payout. Moves nothing. */
  async quote(q: { sourceCurrency: string; destinationCurrency: string; sourceAmount: string; chain: string }) {
    const body: Record<string, unknown> = {
      source_currency: q.sourceCurrency, destination_currency: q.destinationCurrency, source_amount: q.sourceAmount, chain: q.chain,
    };
    if (Number(this.cfg.developerFeePercent) > 0) body.developer_fee = { percentage: this.cfg.developerFeePercent };
    const b = (await this.request({ method: 'POST', path: '/v1/quotes', route: 'POST /v1/quotes', body })).body;
    return {
      sourceCurrency: str(b.source_currency), sourceAmount: dec(b.source_amount), destinationCurrency: str(b.destination_currency),
      destinationAmount: dec(b.destination_amount), chain: str(b.chain), side: str(b.side), rate: dec(b.rate), rateUnit: str(b.rate_unit),
      rateId: str(b.rate_id), fees: Array.isArray(b.fees) ? b.fees.map((f: any) => ({ type: str(f.type), amount: dec(f.amount), currency: str(f.currency) })) : [],
      isEstimate: b.is_estimate !== false, expiresAt: isoTime(b.expires_at),
    };
  }

  async listBanks(): Promise<Array<{ name: string; code: string }>> {
    const b = await this.get('/v1/banks', 'GET /v1/banks');
    const list: any[] = Array.isArray(b?.data) ? b.data : [];
    return list.map((x) => ({ name: String(x.name ?? x.bank_name ?? ''), code: String(x.code ?? x.bank_code ?? '') })).filter((x) => x.code);
  }

  /** POST /v1/banks/resolve. Wrapped in data (docs: response formats). */
  async resolveBank(accountNumber: string, bankCode: string) {
    const b = (await this.request({ method: 'POST', path: '/v1/banks/resolve', route: 'POST /v1/banks/resolve',
      body: { account_number: accountNumber, bank_code: bankCode } })).body;
    return { accountNumber: String(b?.data?.account_number ?? accountNumber), accountName: String(b?.data?.account_name ?? '') };
  }

  async createCustomer(c: { email: string; firstName?: string | null; lastName?: string | null }): Promise<string> {
    const body: Record<string, unknown> = { email: c.email };
    if (c.firstName) body.first_name = c.firstName.slice(0, 100);
    if (c.lastName) body.last_name = c.lastName.slice(0, 100);
    const b = (await this.request({ method: 'POST', path: '/v1/customers', route: 'POST /v1/customers', body })).body;
    if (!b?.id) throw new ProviderError('server_error', 'customer created without id');
    return String(b.id);
  }

  /** Find an existing customer by email (after a 409 on create). */
  async findCustomerByEmail(email: string, maxPages = 20): Promise<string | null> {
    const want = email.trim().toLowerCase();
    for (let page = 1; page <= maxPages; page++) {
      const b = await this.get('/v1/customers', 'GET /v1/customers', { email: want, page, limit: 100 });
      const list: any[] = Array.isArray(b?.data) ? b.data : [];
      const hit = list.find((c) => String(c.email ?? '').toLowerCase() === want);
      if (hit) return String(hit.id);
      const totalPages = int(b?.total_pages);
      if (list.length === 0 || (totalPages !== null && page >= totalPages)) return null;
    }
    return null;
  }

  async createFundingAccount(body: Record<string, unknown>, idempotencyKey: string) {
    if (Number(this.cfg.developerFeePercent) > 0 && !body.developer_fee) body = { ...body, developer_fee: { percentage: this.cfg.developerFeePercent } };
    return (await this.request({ method: 'POST', path: '/v1/funding-accounts', route: 'POST /v1/funding-accounts', body, idempotencyKey })).body;
  }

  async getFundingAccount(id: string) {
    return this.get(`/v1/funding-accounts/${encodeURIComponent(id)}`, 'GET /v1/funding-accounts/:id');
  }

  // -------------------------------------------------------------------------
  // CryptoProvider: health and assets

  async health() {
    try {
      const f = await this.fees();
      return { ok: true, detail: { fees: !!f } };
    } catch (e) {
      const pe = e as ProviderError;
      return { ok: false, detail: { code: pe.code, status: pe.httpStatus } };
    }
  }

  async listAssets(): Promise<ProviderAsset[]> {
    const chains = await this.supportedChains();
    let fees: any = null;
    try { fees = await this.fees(); } catch { fees = null; }
    const out: ProviderAsset[] = [];
    for (const c of chains) {
      const chain = String(c.chain ?? '').toUpperCase();
      if (!chain) continue;
      for (const t of Array.isArray(c.tokens) ? c.tokens : []) {
        const symbol = String(t.symbol ?? '').toUpperCase();
        if (!symbol) continue;
        const fee = withdrawalFeeFor(fees, chain);
        out.push({
          assetId: assetIdOf(symbol, chain), symbol, network: chain, kind: STABLE.has(symbol) ? 'stablecoin' : 'crypto',
          // Knock only takes stablecoin deposits from Daya (INTERNAL_BALANCE is USD).
          depositEnabled: t.deposit_enabled === true && STABLE.has(symbol),
          withdrawEnabled: t.withdraw_enabled === true && STABLE.has(symbol),
          minDeposit: null, withdrawalFee: fee?.amount ?? null, withdrawalFeeCurrency: fee?.currency ?? null, minWithdrawal: null,
          raw: { chain: c.chain, display_name: c.display_name, chain_id: c.chain_id, token: t },
        });
      }
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // Deposit addresses (permanent crypto funding accounts)

  async generateAddress(assetId: string, opts: { label: string; bankId?: string; accountNumber?: string; narration?: string; autoSettlement?: boolean }): Promise<GeneratedAddress> {
    if (opts.autoSettlement || opts.bankId) {
      throw new ProviderError('validation', 'automatic bank settlement is not enabled for Daya yet');
    }
    const { symbol, chain } = splitAssetId(assetId);
    const customerId = await this.customerFor(opts.label);
    const fa = await this.createFundingAccount({
      type: 'PERMANENT', rail: 'CRYPTO_ADDRESS', customer: { customer_id: customerId }, asset: symbol, chain,
      settlement_destination: { type: 'INTERNAL_BALANCE' },
    }, `knock-addr-${opts.label}-${assetId}`);
    return toAddress(fa);
  }

  async listAddresses(page: number, size: number): Promise<Page<GeneratedAddress & { asset?: string | null; label?: string | null }>> {
    const b = await this.get('/v1/funding-accounts', 'GET /v1/funding-accounts', { page, limit: size, rail: 'CRYPTO_ADDRESS' });
    const list: any[] = Array.isArray(b?.data) ? b.data : [];
    const items = list.filter((f) => f.rail === 'CRYPTO_ADDRESS').map((f) => ({
      ...toAddress(f), asset: f.asset && f.chain ? assetIdOf(String(f.asset), String(f.chain)) : null, label: null,
    }));
    const totalPages = int(b?.total_pages);
    return { items, page, hasNextPage: totalPages !== null ? page < totalPages : list.length === size, totalDocs: int(b?.total) ?? undefined };
  }

  async setAutoSettlement(_id: string, enabled: boolean) {
    if (enabled) throw new ProviderError('validation', 'automatic bank settlement is not enabled for Daya yet');
  }

  async setAddressBank(): Promise<void> {
    throw new ProviderError('validation', 'automatic bank settlement is not enabled for Daya yet');
  }

  // -------------------------------------------------------------------------
  // Deposits

  async getDeposit(id: string): Promise<ProviderDeposit> {
    return normalizeDeposit(await this.get(`/v1/deposits/${encodeURIComponent(id)}`, 'GET /v1/deposits/:id'), null);
  }

  async listDeposits(page: number, size: number): Promise<Page<ProviderDeposit>> {
    const b = await this.get('/v1/deposits', 'GET /v1/deposits', { page, limit: Math.min(size, 200) });
    const list: any[] = Array.isArray(b?.data) ? b.data : [];
    const totalPages = int(b?.total_pages);
    return { items: list.map((d) => normalizeDeposit(d, null)), page, hasNextPage: totalPages !== null ? page < totalPages : list.length === size, totalDocs: int(b?.total) ?? undefined };
  }

  // -------------------------------------------------------------------------
  // Withdrawals (Daya transfers)

  async getWithdrawal(id: string): Promise<ProviderWithdrawal> {
    return normalizeTransfer(await this.get(`/v1/transfers/${encodeURIComponent(id)}`, 'GET /v1/transfers/:id'), null);
  }

  async listWithdrawals(page: number, size: number): Promise<Page<ProviderWithdrawal>> {
    const b = await this.get('/v1/transfers', 'GET /v1/transfers', { page, limit: Math.min(size, 200) });
    const list: any[] = Array.isArray(b?.data) ? b.data : [];
    const totalPages = int(b?.total_pages);
    return { items: list.map((t) => normalizeTransfer(t, null)), page, hasNextPage: totalPages !== null ? page < totalPages : list.length === size, totalDocs: int(b?.total) ?? undefined };
  }

  async validateAddress(_token: string, network: string | null, address: string) {
    // Daya has no validate endpoint; check the format for the chain. Daya
    // rejects a bad address on create too (VALIDATION_FAILED, nothing debited).
    const re = ADDRESS_FORMATS[(network ?? '').toUpperCase()];
    return { valid: !!re && re.test(address.trim()), raw: { checked: 'format', network } };
  }

  async estimateNetworkFee(_token: string, _amount: string, _wallet: string, network?: string | null): Promise<NetworkFeeEstimate> {
    const fees = await this.fees();
    const f = withdrawalFeeFor(fees, (network ?? '').toUpperCase());
    const level = { networkFee: f?.amount ?? null, networkFeeUsd: f?.amount ?? null };
    return { low: level, medium: level, high: level }; // Daya charges one flat fee per chain
  }

  withdrawCrypto(req: CryptoWithdrawalRequest): Promise<SubmitOutcome> {
    if (!req.network) return Promise.resolve({ outcome: 'rejected', code: 'validation', message: 'chain is required' });
    return this.submit({
      method: 'POST', path: '/v1/transfers', route: 'POST /v1/transfers', financial: true, idempotencyKey: req.externalId,
      body: {
        currency: 'USD', amount: req.amountUsd, reference: req.externalId,
        destination: { type: 'CRYPTO_ADDRESS', crypto_address: { asset: req.token.toUpperCase(), chain: req.network.toUpperCase(), address: req.walletAddress } },
      },
    });
  }

  withdrawBank(req: BankWithdrawalRequest): Promise<SubmitOutcome> {
    // Naira bank payouts are 9PSB's job; this exists for completeness and
    // pays a Daya saved recipient from the merchant USD withdrawal balance.
    return this.submit({
      method: 'POST', path: '/v1/transfers', route: 'POST /v1/transfers', financial: true, idempotencyKey: req.externalId,
      body: { currency: 'NGN', amount: req.amount, reference: req.externalId, recipient_id: req.savedAccountId },
    });
  }

  /** Financial POST: one attempt. Timeouts and 5xx are "unknown": resolved by reference, never resent. */
  private async submit(c: Call): Promise<SubmitOutcome> {
    try {
      const r = await this.request(c);
      const id = str(r.body?.id ?? r.body?.data?.id);
      if (!id) return { outcome: 'unknown', code: 'server_error', message: 'accepted without an id' };
      return { outcome: 'accepted', providerId: id, raw: r.body };
    } catch (e) {
      const pe = e as ProviderError;
      if (['timeout', 'network_error', 'server_error', 'capacity'].includes(pe.code) || (pe.httpStatus ?? 0) >= 500 || pe.code === 'conflict') {
        // 409 IDEMPOTENCY_CONFLICT / 503 INTEGRATION_FAILED: outcome unknown.
        return { outcome: 'unknown', code: pe.code === 'timeout' || pe.code === 'network_error' ? pe.code : 'server_error', message: pe.message };
      }
      return { outcome: 'rejected', code: pe.code, message: pe.message };
    }
  }

  // -------------------------------------------------------------------------
  // Webhooks: HMAC-SHA256 of the raw body, lowercase hex, X-Daya-Signature.

  authenticateWebhook(raw: string, headers: Headers, sourceIp: string | null) {
    if (this.cfg.webhookIps.length && (!sourceIp || !this.cfg.webhookIps.includes(sourceIp))) return { ok: false, reason: 'source_ip_not_allowed' };
    const got = (headers.get('x-daya-signature') ?? '').trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(got)) return { ok: false, reason: got ? 'malformed_signature' : 'missing_signature' };
    const g = Buffer.from(got, 'hex');
    const match = this.cfg.webhookSecrets().some((s) => {
      const want = createHmac('sha256', s).update(raw, 'utf8').digest();
      return want.length === g.length && timingSafeEqual(want, g);
    });
    return match ? { ok: true } : { ok: false, reason: 'bad_signature' };
  }

  parseWebhook(raw: string): { meta: EnvelopeMeta; event: ProviderEvent } {
    const b = parseExact(raw);
    if (!b || typeof b !== 'object' || typeof b.event !== 'string' || !b.id) throw new ProviderError('validation', 'not a Daya event');
    const d = b.data ?? {};
    const type: string = b.event;
    const meta: EnvelopeMeta = { eventId: String(b.id), eventType: type, eventTime: isoTime(b.timestamp), resourceId: str(d.id) };
    let event: ProviderEvent;
    if (type.startsWith('deposit.')) {
      event = { kind: 'deposit', deposit: normalizeDeposit(d, type) };
    } else if (type.startsWith('transfer.')) {
      event = { kind: 'withdrawal', withdrawal: normalizeTransfer(d, type) };
    } else if (type.startsWith('funding_account.')) {
      const active = activeInstruction(d, 'CRYPTO_ADDRESS');
      if (d.rail === 'CRYPTO_ADDRESS' && active?.address) {
        event = { kind: 'address.created', address: { ...toAddress(d), asset: assetIdOf(String(d.asset), String(d.chain)), label: '' } };
      } else {
        event = { kind: 'funding_account', id: String(d.id ?? ''), status: str(d.status), raw: d };
      }
    } else {
      event = { kind: 'unknown', type };
    }
    return { meta, event };
  }

  // -------------------------------------------------------------------------
  // Sandbox only

  /** POST /v1/sandbox/deposits: simulate a customer paying a funding account. */
  async mockTrade(body: Record<string, unknown>): Promise<unknown> {
    if (this.env !== 'sandbox') throw new ProviderError('forbidden', 'sandbox only');
    return (await this.request({ method: 'POST', path: '/v1/sandbox/deposits', route: 'POST /v1/sandbox/deposits', body, idempotencyKey: randomUUID() })).body;
  }
}

// ---------------------------------------------------------------------------
// Normalisers

function activeInstruction(fa: any, type: string): any | null {
  const list: any[] = Array.isArray(fa?.instructions) ? fa.instructions : [];
  return list.find((i) => i?.type === type && i?.status === 'ACTIVE') ?? null;
}

function toAddress(fa: any): GeneratedAddress {
  if (!fa?.id) throw new ProviderError('server_error', 'funding account without id');
  const i = activeInstruction(fa, 'CRYPTO_ADDRESS');
  // A PENDING account has no address yet: funding_account.active fills it in.
  return { providerAddressId: String(fa.id), address: i?.address ? String(i.address) : (null as unknown as string), memo: null, raw: fa };
}

function withdrawalFeeFor(fees: any, chain: string): { amount: string; currency: string } | null {
  const cw = fees?.crypto_withdrawals;
  const f = chain === 'ETHEREUM' ? cw?.ethereum_fee : chain === 'TRON' ? cw?.tron_fee : cw?.default_fee;
  const amount = dec(f?.amount);
  return amount ? { amount, currency: String(f?.currency ?? 'USD').toUpperCase() } : null;
}

const DEPOSIT_EVENT_STATUS: Record<string, string> = {
  'deposit.received': 'RECEIVED', 'deposit.processing': 'PROCESSING', 'deposit.requires_review': 'REQUIRES_REVIEW',
  'deposit.completed': 'COMPLETED', 'deposit.failed': 'FAILED', 'deposit.reversed': 'REVERSED',
};

/** Daya deposit -> Knock deposit. Credit only COMPLETED + settled to INTERNAL_BALANCE. */
export function normalizeDeposit(d: any, eventType: string | null): ProviderDeposit {
  if (!d?.id) throw new ProviderError('validation', 'deposit without id');
  const s = String(d.status ?? (eventType ? DEPOSIT_EVENT_STATUS[eventType] : '') ?? '').toUpperCase();
  const settlement = str(d.settlement_status)?.toUpperCase() ?? null;
  const mode = str(d.settlement_mode)?.toUpperCase() ?? null;
  const flag = str(d.flag_code);
  let status: DepositStatus;
  let subStatus: string | null = s.toLowerCase() || null;
  let reason: string | null = str(d.flag_message) ?? flag;
  switch (s) {
    case 'COMPLETED':
    case 'SETTLED':
      if (mode && mode !== 'INTERNAL_BALANCE') {
        // Funds went somewhere other than Knock's Daya balance (on-chain,
        // bank, customer NGN balance): never credit the Knock wallet for it.
        status = 'under_review';
        reason = `settled by Daya to ${mode}, not to Knock's balance`;
      } else {
        status = settlement && settlement !== 'COMPLETED' ? 'pending' : 'completed';
      }
      break;
    case 'FAILED':
      status = 'failed';
      break;
    case 'REVERSED':
      status = 'failed';
      subStatus = 'reversed';
      reason = reason ?? 'reversed by Daya';
      break;
    case 'REQUIRES_REVIEW':
    case 'FLAGGED':
      status = flag && /min|below|amount/i.test(flag) ? 'flagged' : 'under_review';
      break;
    default:
      status = 'pending';
  }
  const ca = d.customer_amount && typeof d.customer_amount === 'object' ? d.customer_amount : null;
  // customer_amount is what the customer is owed after Daya's and the developer fee;
  // settled_amount is the fallback when no developer fee is configured.
  const creditedRaw = dec(ca?.amount) ?? dec(d.settled_amount);
  const currency = creditCurrency(str(ca?.currency) ?? str(d.settled_currency));
  const credited = creditedRaw && currency ? truncDecimal(creditedRaw, currency === 'USD' || currency === 'NGN' ? 2 : 8) : null;
  const isCrypto = String(d.type ?? '').toUpperCase() === 'CRYPTO_DEPOSIT';
  return {
    tradeId: String(d.id),
    status,
    subStatus,
    asset: d.asset && d.chain ? assetIdOf(String(d.asset), String(d.chain)) : str(d.asset ?? d.currency),
    destinationAddress: null,
    walletId: str(d.funding_account_id),
    cryptoAmount: isCrypto ? dec(d.amount) : null,
    amountInUsd: null,
    amountCredited: credited,
    currency,
    txHash: str(d.tx_hash),
    confirmations: null,
    rate: dec(d.rate),
    conversionRate: null,
    feeAmountUsd: dec(d.fees?.total_fee_usd),
    feePercentage: null,
    reason,
    raw: d,
  };
}

const TRANSFER_EVENT_STATUS: Record<string, WithdrawalStatus> = {
  'transfer.created': 'pending', 'transfer.processing': 'processing', 'transfer.requires_review': 'processing',
  'transfer.submitted': 'processing', 'transfer.completed': 'completed', 'transfer.failed': 'rejected', 'transfer.reversed': 'reversed',
};

export function normalizeTransfer(t: any, eventType: string | null): ProviderWithdrawal {
  if (!t?.id) throw new ProviderError('validation', 'transfer without id');
  const s = String(t.status ?? '').toUpperCase();
  const status: WithdrawalStatus =
    s === 'SETTLED' || s === 'COMPLETED' ? 'completed'
    : s === 'FAILED' ? 'rejected' // terminal failure: nothing delivered, reservation is released
    : s === 'REVERSED' ? 'reversed'
    : s === 'PROCESSING' || s === 'SUBMITTED' || s === 'REQUIRES_REVIEW' ? 'processing'
    : (eventType && TRANSFER_EVENT_STATUS[eventType]) || 'pending';
  return {
    id: String(t.id),
    status,
    amount: dec(t.amount),
    payoutAmount: dec(t.amount),
    currency: str(t.currency)?.toUpperCase() ?? null,
    fee: dec(t.fee),
    txHash: str(t.tx_hash ?? t.transaction_hash),
    reference: str(t.reference),
    externalId: str(t.reference),
    reason: str(t.failure_reason ?? t.failure?.message ?? t.flag_message),
    meta: { debit_currency: t.debit_currency ?? null, debit_amount: t.debit_amount ?? null, rail: t.rail ?? null },
    createdAt: isoTime(t.created_at),
    updatedAt: isoTime(t.settled_at ?? t.updated_at),
    raw: t,
  };
}

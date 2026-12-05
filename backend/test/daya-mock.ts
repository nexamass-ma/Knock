// A Daya-shaped test server built from docs.daya.co (2026-12-05). TEST DOUBLE
// ONLY: it lets the adapter, webhook engine and ledger run end to end without
// sandbox credentials. It is never used by the running service and is not
// evidence of how the real API behaves; docs/DAYA_INTEGRATION.md lists what
// still needs confirming in Daya's sandbox.
import { createHmac, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';

type Json = Record<string, any>;

export interface DayaMockOptions {
  apiKey: string;
  webhookSecret: string;
  webhookUrl: string;
  /** Payment-provider collection charge added to temporary NGN accounts. */
  collectionChargeNgn?: number;
}

export class DayaMock {
  server!: Server;
  url = '';
  o: DayaMockOptions;
  customers = new Map<string, Json>();
  fundingAccounts = new Map<string, Json>();
  deposits = new Map<string, Json>();
  transfers = new Map<string, Json>();
  idem = new Map<string, { body: string; status: number; response: Json }>();
  rates = new Map<string, Json>();
  outbox: Json[] = [];
  requests: Array<{ method: string; path: string; body: any; headers: Record<string, string | string[] | undefined> }> = [];
  faults = new Map<string, Array<{ status?: number; body?: unknown; delayMs?: number; acceptThenFail?: boolean }>>();
  /** Make newly created crypto funding accounts start PENDING (address comes by webhook). */
  pendingAddresses = false;

  constructor(o: DayaMockOptions) {
    this.o = o;
  }

  async start() {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => void this.handle(req.method!, req.url!, Buffer.concat(chunks).toString('utf8'), req.headers, res));
    });
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    const a = this.server.address() as { port: number };
    this.url = `http://127.0.0.1:${a.port}`;
  }

  stop() {
    return new Promise<void>((r) => this.server.close(() => r()));
  }

  fault(route: string, f: { status?: number; body?: unknown; delayMs?: number; acceptThenFail?: boolean }) {
    this.faults.set(route, [...(this.faults.get(route) ?? []), f]);
  }

  sign(body: string, secret = this.o.webhookSecret) {
    return createHmac('sha256', secret).update(body).digest('hex');
  }

  emit(event: string, data: Json) {
    this.outbox.push({ event, id: randomUUID(), data: structuredClone(data), timestamp: new Date().toISOString() });
  }

  /** POST queued events to Knock, signed. Returns HTTP statuses. */
  async deliver(opts: { secret?: string; duplicate?: boolean } = {}) {
    const out: number[] = [];
    const events = this.outbox.splice(0);
    for (const e of opts.duplicate ? [...events, ...events] : events) {
      const body = JSON.stringify(e);
      const r = await fetch(this.o.webhookUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'x-daya-signature': this.sign(body, opts.secret) }, body });
      out.push(r.status);
    }
    return out;
  }

  // -------------------------------------------------------------------------

  private async handle(method: string, rawUrl: string, raw: string, headers: Json, res: any) {
    const url = new URL(rawUrl, 'http://x');
    const path = url.pathname;
    let body: any = null;
    try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }
    this.requests.push({ method, path, body, headers });
    const send = (status: number, b: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(b));
    };
    const err = (status: number, code: string, message: string) => send(status, { error: { code, message, request_id: randomUUID() } });

    const route = `${method} ${path.replace(/\/[0-9a-f-]{36}$/, '/:id')}`;
    const f = this.faults.get(route)?.shift();
    if (f?.delayMs) await new Promise((r) => setTimeout(r, f.delayMs));
    if (f?.status && !f.acceptThenFail) return send(f.status, f.body ?? { error: { code: 'INTERNAL', message: 'fault' } });

    if (path !== '/v1/supported-chains' && headers['x-api-key'] !== this.o.apiKey) return err(401, 'UNAUTHORIZED', 'invalid api key');

    // Idempotent writes: same key + same body replays; different body conflicts.
    const key = (headers['x-idempotency-key'] ?? headers['idempotency-key']) as string | undefined;
    if (method === 'POST' && key && this.idem.has(route + key)) {
      const prev = this.idem.get(route + key)!;
      if (prev.body !== raw) return err(409, 'IDEMPOTENCY_CONFLICT', 'key reused with a different body');
      return send(prev.status, prev.response);
    }
    const remember = (status: number, response: Json) => {
      if (key) this.idem.set(route + key, { body: raw, status, response });
      if (f?.acceptThenFail) return send(f.status ?? 504, { error: { code: 'INTERNAL', message: 'gateway timeout' } });
      send(status, response);
    };

    if (method === 'GET' && path === '/v1/supported-chains') {
      return send(200, { data: [
        { chain: 'ETHEREUM', display_name: 'Ethereum', chain_id: 11155111, tokens: [
          { symbol: 'USDC', decimals: 6, contract_address: '0xusdc', deposit_enabled: true, withdraw_enabled: true },
          { symbol: 'USDT', decimals: 6, contract_address: '0xusdt', deposit_enabled: true, withdraw_enabled: false },
        ] },
        { chain: 'BASE', display_name: 'Base', tokens: [{ symbol: 'USDC', decimals: 6, deposit_enabled: false, withdraw_enabled: false }] },
      ] });
    }
    if (method === 'GET' && path === '/v1/fees') {
      return send(200, {
        ngn: { deposit_fee_percent: '1.0000', deposit_fee_cap: { amount: '100.00', currency: 'NGN' }, transfer_fee_percent: '1.0000',
          transfer_fee_cap: { amount: '100.00', currency: 'NGN' }, low_value_transfer_fee: { amount: '20.00', currency: 'NGN' },
          low_value_transfer_threshold: { amount: '1000.00', currency: 'NGN' }, minimum_transfer_amount: { amount: '100.00', currency: 'NGN' } },
        usd_virtual_account: { deposit_fee_percent: '0.2000' }, usd_transfers: { fee_percent: '0.2000' },
        crypto_withdrawals: { default_fee: { amount: '0.10', currency: 'USD' }, ethereum_fee: { amount: '0.20', currency: 'USD' }, tron_fee: { amount: '1.00', currency: 'USD' } },
      });
    }
    if (method === 'GET' && path === '/v1/rates') {
      const r = { rate_id: randomUUID(), from: 'NGN', to: url.searchParams.get('to'), side: url.searchParams.get('side'), rate: 1500.0, inverse_rate: 0.000666,
        fee_bps: 50, min_deposit_ngn: 1500.0, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 30 * 60_000).toISOString() };
      this.rates.set(r.rate_id, r);
      return send(200, r);
    }
    if (method === 'POST' && path === '/v1/quotes') {
      const src = Number(body.source_amount);
      const dest = body.source_currency === 'NGN' ? ((src - 100) / 1500 - 0.1).toFixed(6) : (src * 1480 - 100).toFixed(2);
      return send(200, { source_currency: body.source_currency, destination_currency: body.destination_currency, source_amount: body.source_amount,
        destination_amount: dest, chain: body.chain, side: body.source_currency === 'NGN' ? 'BUY' : 'SELL', rate: '1500.00000000', rate_unit: 'NGN_PER_USD',
        rate_id: randomUUID(), fees: [], is_estimate: true, expires_at: new Date(Date.now() + 1800_000).toISOString() });
    }
    if (method === 'GET' && path === '/v1/banks') return send(200, { data: [{ name: 'Access Bank', code: '044' }, { name: 'Fidelity Bank', code: '070' }] });
    if (method === 'POST' && path === '/v1/banks/resolve') {
      if (body.bank_code === '044' && body.account_number === '0690000031') return send(200, { data: { account_number: '0690000031', account_name: 'DAYA SANDBOX TEST ACCOUNT' } });
      return err(400, 'VALIDATION_FAILED', 'account could not be resolved');
    }

    // Customers
    if (method === 'POST' && path === '/v1/customers') {
      const email = String(body.email ?? '').trim().toLowerCase();
      if ([...this.customers.values()].some((c) => c.email === email)) return err(409, 'CONFLICT', 'Customer with this email already exists for this merchant');
      const c = { id: randomUUID(), email, first_name: body.first_name, last_name: body.last_name, is_verified: false, tier_1_kyc_complete: false,
        tier_2_kyc_complete: false, capabilities: [], rejection_reasons: [], created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      this.customers.set(c.id, c);
      return remember(201, c);
    }
    if (method === 'GET' && path === '/v1/customers') {
      const email = url.searchParams.get('email');
      const all = [...this.customers.values()].filter((c) => !email || c.email === email);
      return send(200, { data: all, page: 1, limit: 50, total: all.length, total_pages: 1 });
    }

    // Funding accounts
    if (method === 'POST' && path === '/v1/funding-accounts') {
      if (!key) return err(400, 'VALIDATION_FAILED', 'X-Idempotency-Key is required');
      if (!this.customers.has(body?.customer?.customer_id)) return err(400, 'VALIDATION_FAILED', 'customer not found');
      const now = new Date();
      if (body.rail === 'CRYPTO_ADDRESS') {
        if (body.type === 'PERMANENT') {
          const live = [...this.fundingAccounts.values()].find((x) => x.rail === 'CRYPTO_ADDRESS' && x.type === 'PERMANENT' && x.customer_id === body.customer.customer_id && x.asset === body.asset && x.chain === body.chain);
          if (live) return remember(200, live);
        }
        const id = randomUUID();
        const fa: Json = { object: 'funding_account', id, type: body.type, status: this.pendingAddresses ? 'PENDING' : 'ACTIVE', rail: 'CRYPTO_ADDRESS', customer_id: body.customer.customer_id,
          asset: body.asset, chain: body.chain, developer_fee: body.developer_fee ?? { percentage: '0' }, settlement_destination: body.settlement_destination,
          instructions: this.pendingAddresses ? [] : [{ type: 'CRYPTO_ADDRESS', status: 'ACTIVE', address: '0x' + id.replace(/-/g, '').padEnd(40, 'a').slice(0, 40), chain: body.chain }],
          created_at: now.toISOString(), updated_at: now.toISOString() };
        this.fundingAccounts.set(id, fa);
        this.emit('funding_account.created', fa);
        return remember(201, fa);
      }
      if (body.rail === 'NGN_VIRTUAL_ACCOUNT') {
        if (body.type === 'TEMPORARY') {
          const r = this.rates.get(body.settlement_destination?.rate_id);
          if (!r) return err(400, 'VALIDATION_FAILED', 'rate_id is required for temporary NGN accounts');
          if (!Number.isInteger(body.amount)) return err(400, 'VALIDATION_FAILED', 'amount must be an integer');
        }
        const id = randomUUID();
        const charge = this.o.collectionChargeNgn ?? 0;
        const fa: Json = { object: 'funding_account', id, type: body.type, status: 'ACTIVE', rail: 'NGN_VIRTUAL_ACCOUNT', customer_id: body.customer.customer_id,
          currency: 'NGN', amount: body.amount !== undefined ? (body.amount + charge).toFixed(2) : undefined, developer_fee: body.developer_fee ?? { percentage: '0' },
          settlement_destination: body.settlement_destination,
          instructions: [{ type: 'NGN_VIRTUAL_ACCOUNT', provider: 'FLUTTERWAVE', provider_availability: { status: 'OPERATIONAL' }, status: 'ACTIVE',
            bank_name: 'Wema Bank', bank_code: '035', account_number: String(Math.floor(1e9 + Math.random() * 8e9)), account_name: 'Daya - Knock customer', currency: 'NGN' }],
          expires_at: body.type === 'TEMPORARY' ? new Date(now.getTime() + 30 * 60_000).toISOString() : undefined,
          created_at: now.toISOString(), updated_at: now.toISOString() };
        this.fundingAccounts.set(id, fa);
        return remember(201, fa);
      }
      return err(400, 'VALIDATION_FAILED', 'unsupported rail');
    }
    let m = /^\/v1\/funding-accounts\/([0-9a-f-]{36})$/.exec(path);
    if (method === 'GET' && m) return this.fundingAccounts.has(m[1]) ? send(200, this.fundingAccounts.get(m[1])) : err(404, 'NOT_FOUND', 'not found');
    if (method === 'GET' && path === '/v1/funding-accounts') {
      const all = [...this.fundingAccounts.values()].filter((x) => !url.searchParams.get('rail') || x.rail === url.searchParams.get('rail'));
      return send(200, { data: all, page: 1, limit: 50, total: all.length, total_pages: 1 });
    }

    // Deposits
    m = /^\/v1\/deposits\/([0-9a-f-]{36})$/.exec(path);
    if (method === 'GET' && m) return this.deposits.has(m[1]) ? send(200, this.deposits.get(m[1])) : err(404, 'NOT_FOUND', 'not found');
    if (method === 'GET' && path === '/v1/deposits') {
      const all = [...this.deposits.values()];
      return send(200, { data: all, page: 1, limit: 50, total: all.length, total_pages: 1 });
    }

    // Sandbox deposits
    if (method === 'POST' && path === '/v1/sandbox/deposits') {
      const fa = this.fundingAccounts.get(body.funding_account_id);
      if (!fa) return err(404, 'NOT_FOUND', 'funding account not found');
      const d = this.simulate(fa, body.scenario ?? 'COMPLETED', body);
      return send(201, { message: 'Sandbox deposit created for processing.', deposit_id: d.id, status: d.status, scenario: body.scenario });
    }

    // Transfers
    if (method === 'POST' && path === '/v1/transfers') {
      if (!key) return err(400, 'VALIDATION_FAILED', 'Idempotency-Key is required');
      const t = { id: randomUUID(), reference: body.reference, status: 'PROCESSING', rail: body.destination?.type === 'CRYPTO_ADDRESS' ? 'CRYPTO' : 'NGN_BANK',
        currency: body.currency, amount: body.amount, debit_currency: 'USD', debit_scope: 'MERCHANT', debit_amount: body.amount, fee: '0.20',
        destination: body.destination, created_at: new Date().toISOString() };
      this.transfers.set(t.id, t);
      this.emit('transfer.created', t);
      return remember(201, t);
    }
    m = /^\/v1\/transfers\/([0-9a-f-]{36})$/.exec(path);
    if (method === 'GET' && m) return this.transfers.has(m[1]) ? send(200, this.transfers.get(m[1])) : err(404, 'NOT_FOUND', 'not found');
    if (method === 'GET' && path === '/v1/transfers') {
      const all = [...this.transfers.values()];
      return send(200, { data: all, page: 1, limit: 50, total: all.length, total_pages: 1 });
    }
    err(404, 'NOT_FOUND', `no route ${method} ${path}`);
  }

  /** Create a deposit on a funding account and queue its webhooks. */
  simulate(fa: Json, scenario: string, extra: Json = {}) {
    const isCrypto = fa.rail === 'CRYPTO_ADDRESS';
    const id = randomUUID();
    const amount = extra.amount ?? (isCrypto ? '12.50' : fa.amount ?? '50000.00');
    const settledUsd = isCrypto ? (Number(amount) - 0.05).toFixed(4) : ((Number(amount) - 100) / 1500).toFixed(6);
    const pct = Number(fa.developer_fee?.percentage ?? 0);
    const devFee = (Number(settledUsd) * pct / 100).toFixed(6);
    const d: Json = {
      id, type: isCrypto ? 'CRYPTO_DEPOSIT' : 'NGN_DEPOSIT', funding_account_id: fa.id, customer_id: fa.customer_id,
      amount: String(amount), currency: isCrypto ? fa.asset : 'NGN', status: 'RECEIVED', settlement_status: 'PENDING',
      settlement_mode: extra.settlement_mode ?? fa.settlement_destination?.type ?? 'INTERNAL_BALANCE',
      asset: isCrypto ? fa.asset : undefined, chain: isCrypto ? fa.chain : undefined, tx_hash: isCrypto ? '0xtx' + id.slice(0, 8) : undefined,
      settled_amount: settledUsd, settled_currency: 'USD', rate: isCrypto ? undefined : '1500.00',
      fees: { total_fee_usd: '0.0500' },
      developer_fee: pct ? { percentage: String(pct), amount: devFee, currency: 'USD' } : undefined,
      customer_amount: pct ? { amount: (Number(settledUsd) - Number(devFee)).toFixed(6), currency: 'USD' } : undefined,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    this.deposits.set(id, d);
    this.emit('deposit.received', d);
    this.advance(id, scenario);
    return d;
  }

  advance(id: string, scenario: string) {
    const d = this.deposits.get(id)!;
    const set = (status: string, settlement: string, event: string, x: Json = {}) => {
      Object.assign(d, { status, settlement_status: settlement, updated_at: new Date().toISOString() }, x);
      this.emit(event, d);
    };
    if (scenario === 'PROCESSING') set('PROCESSING', 'PROCESSING', 'deposit.processing');
    else if (scenario === 'COMPLETED') set('COMPLETED', 'COMPLETED', 'deposit.completed');
    else if (scenario === 'REQUIRES_REVIEW') set('REQUIRES_REVIEW', 'REQUIRES_REVIEW', 'deposit.requires_review', { flag_code: 'late_deposit', flag_message: 'Deposit arrived after the rate expired' });
    else if (scenario === 'FAILED') set('FAILED', 'FAILED', 'deposit.failed');
    else if (scenario === 'REVERSED') set('REVERSED', 'REVERSED', 'deposit.reversed');
  }

  settleTransfer(id: string, status: 'SETTLED' | 'FAILED') {
    const t = this.transfers.get(id)!;
    Object.assign(t, { status, settled_at: status === 'SETTLED' ? new Date().toISOString() : undefined, tx_hash: status === 'SETTLED' ? '0xpaid' : undefined });
    this.emit(status === 'SETTLED' ? 'transfer.completed' : 'transfer.failed', t);
  }
}

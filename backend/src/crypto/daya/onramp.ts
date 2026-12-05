// Daya customers, "buy with naira" onramps, quotes and bank lookups.
//
// Rules (docs.daya.co, 2026-12-05):
//   * Every funding account belongs to a Daya customer, created once per
//     Knock user (provider_customers).
//   * A temporary NGN onramp needs a fresh BUY rate_id. The customer must pay
//     the EXACT `amount` from Daya's create response (it can include a
//     payment-provider collection charge). Knock stores and shows it verbatim.
//   * Only ACTIVE instructions are shown. A PENDING account is refreshed on
//     funding_account.* webhooks or when the customer reloads it.
//   * Money is credited only by the deposit engine (CryptoService) on a
//     provider-verified deposit.completed, from customer_amount.
import type { Db } from '../../db.ts';
import { ApiError } from '../../db.ts';
import { dec, toJson } from '../json.ts';
import { ProviderError } from '../provider.ts';
import type { DayaAdapter } from './adapter.ts';

export interface CustomerContact {
  email: string;
  firstName?: string | null;
  lastName?: string | null;
}
/** Where the customer's email and legal name come from (Supabase auth + KYC). */
export type ContactLookup = (userId: string) => Promise<CustomerContact | null>;

/** Default contact lookup: auth.users email + the profile display name. */
export const pgContactLookup = (db: Db): ContactLookup => async (userId) => {
  const [hasAuth] = await db.query<{ ok: boolean }>(
    `select exists (select 1 from information_schema.tables where table_schema = 'auth' and table_name = 'users') as ok`);
  if (!hasAuth?.ok) return null;
  const [r] = await db.query<{ email: string | null; display_name: string }>(
    `select u.email, p.display_name from knock.profiles p join auth.users u on u.id = p.id where p.id = $1`, [userId]);
  if (!r?.email) return null;
  const [first, ...rest] = r.display_name.trim().split(/\s+/);
  return { email: r.email, firstName: first || null, lastName: rest.join(' ') || null };
};

export class DayaCustomers {
  private db: Db;
  private daya: DayaAdapter;
  private contact: ContactLookup;
  constructor(db: Db, daya: DayaAdapter, contact: ContactLookup) {
    this.db = db;
    this.daya = daya;
    this.contact = contact;
  }

  /** The user's Daya customer id, creating the customer on first use. */
  resolve = async (userId: string): Promise<string> => {
    const [row] = await this.db.query<{ provider_customer_id: string }>(
      `select provider_customer_id from knock.provider_customers where provider = 'daya' and user_id = $1`, [userId]);
    if (row) return row.provider_customer_id;
    const c = await this.contact(userId);
    if (!c?.email) throw new ApiError('profile_incomplete', 'Add an email address to your profile to continue.', 422);
    let id: string;
    try {
      id = await this.daya.createCustomer(c);
    } catch (e) {
      // Duplicate email for this merchant (an earlier attempt whose response was lost).
      if (!(e instanceof ProviderError && e.code === 'conflict')) throw e;
      const found = await this.daya.findCustomerByEmail(c.email);
      if (!found) throw new ApiError('try_later', 'We could not set up your account with our partner. Please try again shortly.', 503);
      id = found;
    }
    await this.db.query(
      `insert into knock.provider_customers (provider, user_id, provider_customer_id) values ('daya', $1, $2) on conflict do nothing`, [userId, id]);
    const [again] = await this.db.query<{ provider_customer_id: string }>(
      `select provider_customer_id from knock.provider_customers where provider = 'daya' and user_id = $1`, [userId]);
    return again.provider_customer_id;
  };
}

const MAX_ONRAMP_NGN = 15_000_000; // ~US$10,000, Daya's per-deposit maximum; deposits above it go to review

/** Multiply/divide decimals exactly: (ngn - fee) / rate, truncated to cents. */
export function estimateUsd(amountNgn: string, feeNgn: string, rate: string): string | null {
  const scale = (s: string, dp: number) => {
    const [i, f = ''] = s.split('.');
    return BigInt(i + (f + '0'.repeat(dp)).slice(0, dp));
  };
  const net = scale(amountNgn, 2) - scale(feeNgn, 2); // kobo
  const r = scale(rate, 8); // NGN per USD * 1e8
  if (net <= 0n || r <= 0n) return null;
  const cents = (net * 100_000_000n) / r; // (kobo / (ngn*1e8)) * 1e8 = cents
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;
}

/** Daya's NGN deposit charge from GET /v1/fees: percent, capped. */
export function ngnDepositFee(fees: any, amountNgn: string): string {
  const pct = dec(fees?.ngn?.deposit_fee_percent) ?? '0';
  const cap = dec(fees?.ngn?.deposit_fee_cap?.amount);
  const [i, f = ''] = amountNgn.split('.');
  const kobo = BigInt(i + (f + '00').slice(0, 2));
  const [pi, pf = ''] = pct.split('.');
  const pct6 = BigInt(pi + (pf + '000000').slice(0, 6)); // percent * 1e6
  let fee = (kobo * pct6) / 100_000_000n; // kobo * pct / 100
  if (cap) {
    const [ci, cf = ''] = cap.split('.');
    const capKobo = BigInt(ci + (cf + '00').slice(0, 2));
    if (fee > capKobo) fee = capKobo;
  }
  return `${fee / 100n}.${(fee % 100n).toString().padStart(2, '0')}`;
}

export function publicOnramp(o: any, deposit?: any) {
  const expired = o.expires_at && new Date(o.expires_at).getTime() < Date.now();
  let status: string;
  if (deposit?.status === 'completed') status = 'completed';
  else if (deposit && ['under_review', 'flagged', 'below_minimum'].includes(deposit.status)) status = 'under_review';
  else if (deposit?.status === 'failed') status = 'failed';
  else if (deposit) status = 'processing';
  else if (o.status === 'failed' || o.status === 'disabled') status = 'failed';
  else if (expired) status = 'expired';
  else if (o.status === 'awaiting_payment') status = 'awaiting_payment';
  else status = 'preparing';
  const showPayment = status === 'awaiting_payment';
  return {
    id: o.id, reference: o.knock_reference, status, asset: o.target_asset,
    requested_amount_ngn: String(o.request_amount_ngn),
    // The exact amount to transfer, exactly as Daya returned it. Do not round.
    pay_amount_ngn: showPayment ? o.pay_amount : null,
    bank: showPayment ? { bank_name: o.bank_name, account_number: o.account_number, account_name: o.account_name } : null,
    provider_notice: showPayment && o.provider_availability?.status && o.provider_availability.status !== 'OPERATIONAL' ? o.provider_availability.message ?? null : null,
    expires_at: o.expires_at,
    rate: o.rate != null ? String(o.rate) : null,
    credited: deposit?.status === 'completed' ? { currency: deposit.credited_currency, amount_minor: String(deposit.customer_net_minor) } : null,
    message: status === 'awaiting_payment'
      ? 'Send the exact amount shown, in one transfer, before the time runs out. A different amount is refunded to you, and some banks (for example Fidelity) reject it.'
      : status === 'under_review' ? 'Your payment is being reviewed. We will update you when it is resolved.'
      : status === 'expired' ? 'This payment window has closed. Start a new purchase to get fresh payment details.'
      : null,
    created_at: o.created_at,
  };
}

export class DayaOnramps {
  private db: Db;
  private daya: DayaAdapter;
  private customers: DayaCustomers;
  constructor(db: Db, daya: DayaAdapter, customers: DayaCustomers) {
    this.db = db;
    this.daya = daya;
    this.customers = customers;
  }

  /** Live chains, never hard-coded. */
  async chains() {
    const chains = await this.daya.supportedChains();
    return chains.map((c: any) => ({
      chain: c.chain, display_name: c.display_name ?? c.chain,
      tokens: (Array.isArray(c.tokens) ? c.tokens : []).map((t: any) => ({
        symbol: t.symbol, deposit_enabled: t.deposit_enabled === true, withdraw_enabled: t.withdraw_enabled === true,
      })),
    }));
  }

  async fees() {
    return this.daya.fees();
  }

  /** Preview of a naira purchase: firm BUY rate, Daya's current deposit fee, estimated USD credit. */
  async quoteOnramp(amountNgn: string, asset: 'USDC' | 'USDT') {
    checkNgn(amountNgn);
    const [rate, fees] = await Promise.all([this.daya.rate('BUY', asset), this.daya.fees()]);
    const fee = ngnDepositFee(fees, amountNgn);
    return {
      amount_ngn: amountNgn, asset, rate: rate.rate, rate_expires_at: rate.expiresAt, min_deposit_ngn: rate.minDepositNgn,
      daya_deposit_fee_ngn: fee,
      estimated_credit_usd: rate.rate ? estimateUsd(amountNgn, fee, rate.rate) : null,
      is_estimate: true,
      note: 'The exact amount to pay is set when you continue (the bank may add a small collection charge).',
    };
  }

  /** Preview of selling stablecoin for naira (POST /v1/quotes, SELL). */
  async quoteOfframp(amount: string, asset: 'USDC' | 'USDT', chain: string) {
    if (!/^\d{1,9}(\.\d{1,6})?$/.test(amount) || Number(amount) <= 0) throw new ApiError('invalid_amount', 'Enter a valid amount.');
    return this.daya.quote({ sourceCurrency: asset, destinationCurrency: 'NGN', sourceAmount: amount, chain: chain.toUpperCase() });
  }

  async banks() {
    return this.daya.listBanks();
  }

  async resolveBank(accountNumber: string, bankCode: string) {
    if (!/^\d{10}$/.test(accountNumber) || !/^\d{3,6}$/.test(bankCode)) throw new ApiError('bad_request', 'Enter a 10-digit account number and a bank.');
    try {
      return await this.daya.resolveBank(accountNumber, bankCode);
    } catch (e) {
      if (e instanceof ProviderError && ['validation', 'bad_request', 'not_found'].includes(e.code)) {
        throw new ApiError('invalid_destination', 'We could not verify that bank account.', 422);
      }
      throw e;
    }
  }

  /**
   * Start a purchase: a temporary NGN account at a locked BUY rate, settling
   * to Knock's Daya balance. Idempotent per (user, Idempotency-Key).
   */
  async createOnramp(userId: string, idempotencyKey: string, body: { amount_ngn: unknown; asset: unknown }) {
    if (!idempotencyKey || idempotencyKey.length < 16 || idempotencyKey.length > 100) throw new ApiError('bad_request', 'Idempotency-Key header is required');
    const amount = String(body.amount_ngn ?? '');
    if (!/^\d{1,9}$/.test(amount)) throw new ApiError('invalid_amount', 'Enter a whole naira amount.');
    if (Number(amount) > MAX_ONRAMP_NGN) throw new ApiError('limit_exceeded', 'That amount is above the limit for one purchase.');
    const asset = String(body.asset ?? 'USDC').toUpperCase();
    if (asset !== 'USDC' && asset !== 'USDT') throw new ApiError('asset_unavailable', 'Choose USDC or USDT.');

    const [u] = await this.db.query<any>('select status, kyc_tier from knock.profiles where id = $1', [userId]);
    if (!u) throw new ApiError('not_found', 'user not found', 404);
    if (u.status !== 'active') throw new ApiError('account_restricted', 'Your account is not active.', 403);
    if (u.kyc_tier < 1) throw new ApiError('kyc_required', 'Verify your identity to buy crypto.', 403);

    const [existing] = await this.db.query<any>(`select * from knock.provider_onramps where user_id = $1 and idempotency_key = $2`, [userId, idempotencyKey]);
    if (existing) return this.present(existing.status === 'creating' ? await this.submit(existing.id) : existing);

    const rate = await this.daya.rate('BUY', asset as 'USDC' | 'USDT');
    if (rate.minDepositNgn && Number(amount) < Number(rate.minDepositNgn)) {
      throw new ApiError('invalid_amount', `The minimum is ₦${rate.minDepositNgn}.`);
    }
    const [row] = await this.db.query<any>(
      `insert into knock.provider_onramps (idempotency_key, user_id, provider, request_amount_ngn, target_asset, rate_id, rate, rate_expires_at)
       values ($1,$2,'daya',$3,$4,$5,$6,$7) on conflict (user_id, idempotency_key) do nothing returning *`,
      [idempotencyKey, userId, amount, asset, rate.rateId, rate.rate, rate.expiresAt]);
    if (!row) return this.present((await this.db.query<any>(`select * from knock.provider_onramps where user_id = $1 and idempotency_key = $2`, [userId, idempotencyKey]))[0]);
    return this.present(await this.submit(row.id));
  }

  /** Send (or resend, same key and body) the create request for a 'creating' row. */
  private async submit(id: string) {
    const [o] = await this.db.query<any>('select * from knock.provider_onramps where id = $1', [id]);
    if (o.status !== 'creating') return o;
    const customerId = await this.customers.resolve(o.user_id);
    let fa: any;
    try {
      fa = await this.daya.createFundingAccount({
        type: 'TEMPORARY', rail: 'NGN_VIRTUAL_ACCOUNT', customer: { customer_id: customerId }, currency: 'NGN',
        amount: Number(o.request_amount_ngn), settlement_destination: { type: 'INTERNAL_BALANCE', rate_id: o.rate_id },
      }, `knock-onramp-${o.id}`);
    } catch (e) {
      if (e instanceof ProviderError && ['timeout', 'network_error', 'server_error', 'rate_limited'].includes(e.code)) {
        // Outcome unknown: keep 'creating'; the next read resends with the same key.
        await this.db.query(`update knock.provider_onramps set last_error = $2, updated_at = now() where id = $1`, [id, `${e.code}: ${e.message}`.slice(0, 300)]);
        throw new ApiError('try_later', 'Our payment partner is slow to respond. Please try again in a moment.', 503);
      }
      await this.db.query(`update knock.provider_onramps set status = 'failed', last_error = $2, updated_at = now() where id = $1`,
        [id, e instanceof Error ? e.message.slice(0, 300) : String(e)]);
      throw e instanceof ProviderError && e.code === 'capacity'
        ? new ApiError('try_later', 'Naira payments are temporarily unavailable. Please try again later.', 503)
        : new ApiError('method_unavailable', 'We could not set up this payment. Please try again.', 422);
    }
    return this.applyFundingAccount(id, fa);
  }

  private async applyFundingAccount(id: string, fa: any) {
    const ins: any[] = Array.isArray(fa?.instructions) ? fa.instructions : [];
    const active = ins.find((i) => i?.type === 'NGN_VIRTUAL_ACCOUNT' && i?.status === 'ACTIVE' && i?.account_number);
    const faStatus = String(fa?.status ?? '').toUpperCase();
    const status = faStatus === 'FAILED' ? 'failed' : faStatus === 'DISABLED' ? 'disabled' : active ? 'awaiting_payment' : 'pending';
    const payAmount = dec(fa?.amount); // exact text from Daya
    const [row] = await this.db.query<any>(
      `update knock.provider_onramps set provider_funding_account_id = coalesce(provider_funding_account_id, $2), status = $3,
         pay_amount = coalesce($4, pay_amount), bank_name = $5, bank_code = $6, account_number = $7, account_name = $8,
         instruction_provider = $9, provider_availability = $10, expires_at = coalesce($11, expires_at), raw = $12, last_error = null, updated_at = now()
       where id = $1 returning *`,
      [id, fa?.id ?? null, status, payAmount, active?.bank_name ?? null, active?.bank_code ?? null, active?.account_number ?? null,
       active?.account_name ?? null, active?.provider ?? null, active?.provider_availability ? toJson(active.provider_availability) : null,
       fa?.expires_at ?? active?.expires_at ?? null, toJson(fa)]);
    if (status === 'awaiting_payment' && !row.pay_amount) {
      // Never show bank details without Daya's exact amount.
      await this.db.query(`update knock.provider_onramps set status = 'pending', last_error = 'no amount in response' where id = $1`, [id]);
      row.status = 'pending';
    }
    return row;
  }

  /** Customer read. Refreshes from Daya while the account is not ready. */
  async getOnramp(userId: string, id: string) {
    let [o] = await this.db.query<any>('select * from knock.provider_onramps where id = $1 and user_id = $2', [id, userId]);
    if (!o) throw new ApiError('not_found', 'Not found.', 404);
    if (o.status === 'creating') o = await this.submit(o.id);
    else if (o.status === 'pending' && o.provider_funding_account_id) {
      o = await this.applyFundingAccount(o.id, await this.daya.getFundingAccount(o.provider_funding_account_id));
    }
    return this.present(o);
  }

  async listOnramps(userId: string) {
    const rows = await this.db.query<any>('select * from knock.provider_onramps where user_id = $1 order by created_at desc limit 50', [userId]);
    return Promise.all(rows.map((r) => this.present(r)));
  }

  /** funding_account.* webhook for an NGN account: re-fetch and update the display details. */
  onFundingAccount = async (id: string): Promise<string> => {
    const [o] = await this.db.query<any>(`select id from knock.provider_onramps where provider = 'daya' and provider_funding_account_id = $1`, [id]);
    if (!o) return `ignored funding account ${id}`;
    await this.applyFundingAccount(o.id, await this.daya.getFundingAccount(id)); // verified read, not the webhook body
    return 'onramp refreshed';
  };

  private async present(o: any) {
    const [d] = await this.db.query<any>(
      `select status, credited_currency, customer_net_minor from knock.crypto_deposits where onramp_id = $1 order by created_at desc limit 1`, [o.id]);
    return publicOnramp(o, d);
  }
}

function checkNgn(s: string) {
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s) || Number(s) <= 0) throw new ApiError('invalid_amount', 'Enter a valid naira amount.');
}

// Knock Admin talks to the database only through the admin_* functions. Each one checks
// on the server that the caller is active staff, passed 2-step sign-in, and has the role.
// "Sample data" mode runs the same calls against an in-browser copy (src/lib/demo.ts).
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { demoRpc } from './demo';

const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? 'https://djpvptztfafyawuaqnrf.supabase.co';
const KEY = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ?? 'sb_publishable_KoR6ENWIq1B_dujs9Vimxw_GdVyu2Ka';

// Session lives in sessionStorage: closing the tab signs staff out.
export const sb: SupabaseClient = createClient(URL_, KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'knock.admin.auth', storage: window.sessionStorage },
});

export const isDemo = () => sessionStorage.getItem('knock.admin.demo') === '1';
export const setDemo = (on: boolean) => (on ? sessionStorage.setItem('knock.admin.demo', '1') : sessionStorage.removeItem('knock.admin.demo'));

export class ApiError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  const msg = (e as { message?: string })?.message ?? String(e);
  const m = /KNOCK:([a-z_]+)\|(.*)$/s.exec(msg);
  if (m) return new ApiError(m[1], m[2]);
  if (/Could not find the function/i.test(msg)) return new ApiError('missing', 'This part is not switched on in the database yet.');
  if (/Failed to fetch|NetworkError/i.test(msg)) return new ApiError('network', 'No connection. Check your internet and try again.');
  return new ApiError('error', msg);
}

export async function rpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (isDemo()) {
    await new Promise((r) => setTimeout(r, 120));
    try {
      return demoRpc(fn, args) as T;
    } catch (e) {
      throw toApiError(e);
    }
  }
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw toApiError(error);
  return data as T;
}

export async function readConfig(): Promise<{ key: string; value: unknown; note: string; updated_at: string; updated_by: string | null }[]> {
  if (isDemo()) return demoRpc('config_list', {}) as any;
  const { data, error } = await sb.from('app_config').select('*').order('key');
  if (error) throw toApiError(error);
  return data ?? [];
}

// ---- 2-step sign-in (TOTP) ----

export async function mfaState(): Promise<{ aal: string; next: string; factorId: string | null }> {
  const { data: lvl } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  const { data: list } = await sb.auth.mfa.listFactors();
  const f = (list?.totp ?? []).find((x) => x.status === 'verified');
  return { aal: lvl?.currentLevel ?? 'aal1', next: lvl?.nextLevel ?? 'aal1', factorId: f?.id ?? null };
}

export async function mfaEnroll(): Promise<{ factorId: string; uri: string; secret: string }> {
  const { data: list } = await sb.auth.mfa.listFactors();
  for (const f of list?.all ?? []) if (f.factor_type === 'totp' && f.status !== 'verified') await sb.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Knock Admin ' + new Date().toISOString().slice(0, 10), issuer: 'Knock Admin' });
  if (error) throw toApiError(error);
  return { factorId: data.id, uri: data.totp.uri, secret: data.totp.secret };
}

export async function mfaVerify(factorId: string, code: string) {
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\D/g, '') });
  if (error) throw new ApiError('mfa', /invalid|expired/i.test(error.message) ? 'That code did not work. Use the newest code in your authenticator app.' : error.message);
}

// Supabase connection for Knock's real accounts. The URL and publishable key are
// public by design (row level security protects each person's data).
import { createClient, SupabaseClient } from '@supabase/supabase-js';

const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? 'https://djpvptztfafyawuaqnrf.supabase.co';
const KEY = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ?? 'sb_publishable_KoR6ENWIq1B_dujs9Vimxw_GdVyu2Ka';

/** "?sandbox=local" keeps everything in this browser only (used for offline demos and tests). */
const forceLocal = (() => {
  try {
    const q = new URLSearchParams(location.search).get('sandbox');
    if (q === 'local') localStorage.setItem('knock.mode', 'local');
    if (q === 'cloud') localStorage.removeItem('knock.mode');
    return localStorage.getItem('knock.mode') === 'local';
  } catch {
    return false;
  }
})();

export const sb: SupabaseClient | null = forceLocal || !URL_ || !KEY ? null : createClient(URL_, KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'knock.auth' } });

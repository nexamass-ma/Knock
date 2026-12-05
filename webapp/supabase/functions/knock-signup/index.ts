// Creates a Knock account with the email already confirmed, so people can use
// the app straight after signing up (no email round trip in the sandbox).
// The browser then signs in with the same email and password.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  let b: { name?: string; email?: string; phone?: string; password?: string; ref?: string };
  try {
    b = await req.json();
  } catch {
    return json({ error: 'Bad request.' }, 400);
  }
  const name = String(b.name ?? '').trim().slice(0, 80);
  const email = String(b.email ?? '').trim().toLowerCase();
  const phone = String(b.phone ?? '').replace(/\s/g, '');
  const password = String(b.password ?? '');
  const ref = String(b.ref ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  if (!name) return json({ error: 'Enter your full name.' }, 400);
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 200) return json({ error: 'Enter a valid email address.' }, 400);
  if (!/^0?[789][01]\d{8}$/.test(phone)) return json({ error: 'Enter a valid Nigerian phone number.' }, 400);
  if (password.length < 8 || password.length > 72) return json({ error: 'Use 8 to 72 characters for your password.' }, 400);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name, phone, ref } });
  if (error) {
    const taken = /already|registered|exists/i.test(error.message);
    return json({ error: taken ? 'An account with this email already exists. Log in instead.' : 'Could not create your account. Try again.' }, taken ? 409 : 400);
  }
  return json({ ok: true });
});

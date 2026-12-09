import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const configured = Boolean(url && key);

// Opt-in: no login, anyone with the link can read and edit the data. Needs supabase/migrations/*_public_access.sql.
export const publicMode = import.meta.env.VITE_PUBLIC_MODE === 'true';

// Only the anon (publishable) key is ever used in the browser. Access is enforced by RLS.
export const supabase = configured
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
  : null;

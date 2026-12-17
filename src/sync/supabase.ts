import { createClient } from '@supabase/supabase-js';

// These three values come from "environment variables" set at build time:
//  - on your computer: in a file called .env.local (see .env.example)
//  - on Cloudflare: Settings → Build → Variables and secrets
// They are PUBLIC values (safe in the app). Never put the Supabase
// "secret" / "service_role" key or the database password here.
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const POWERSYNC_URL = import.meta.env.VITE_POWERSYNC_URL as string | undefined;

// True when all three are set, so the app can go online.
export const onlineConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY && POWERSYNC_URL);

// The names of any settings that are empty, shown on the More tab to help fix setup.
export const missingSettings = [
  ['VITE_SUPABASE_URL', SUPABASE_URL],
  ['VITE_SUPABASE_ANON_KEY', SUPABASE_KEY],
  ['VITE_POWERSYNC_URL', POWERSYNC_URL],
]
  .filter(([, value]) => !value)
  .map(([name]) => name as string);

// The Supabase client: used for logging in and for sending changes up.
// When the app is not configured yet, it is null and the app stays offline-only.
export const supabase = onlineConfigured ? createClient(SUPABASE_URL!, SUPABASE_KEY!) : null;

// Opened from a "set a new password" email link? The link adds
// #...type=recovery to the address (read now, before Supabase removes it).
// An old or used link adds #error_description=... instead.
const firstHash = new URLSearchParams(location.hash.slice(1));
export const passwordRecovery = firstHash.get('type') === 'recovery';
export const linkError = firstHash.get('error_description')?.replace(/\+/g, ' ') ?? '';

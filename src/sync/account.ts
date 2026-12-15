import { db, setShopId, shopId, LOCAL_SHOP_ID } from '../db/database';
import { supabase } from './supabase';
import { SupabaseConnector } from './connector';
import type { Shop } from '../db/schema';

const connector = new SupabaseConnector();

// If linking the phone to the online shop failed, why (shown on the More tab).
export let linkProblem = '';

// Start syncing (runs every time the app opens).
// If someone is logged in but this phone is not linked to the online shop yet
// (for example linking failed last time), try linking again first.
let started: Promise<void> = Promise.resolve();
export function startSync() {
  started = runSync();
  return started;
}
// Wait until the start-up sync step above has finished (used by the More tab).
export function whenStarted() {
  return started;
}
async function runSync() {
  if (!supabase) return;
  const { data } = await supabase.auth.getSession();
  if (!data.session) return;
  try {
    if (shopId() === LOCAL_SHOP_ID) await linkShop(data.session.user.id);
    linkProblem = '';
  } catch (error) {
    linkProblem = (error as Error).message;
    return;
  }
  await db.connect(connector);
}

export type LoginResult = 'ok' | 'check-email';

// Log in (or create an account), then link this phone to the online shop.
export async function logIn(email: string, password: string, newAccount: boolean): Promise<LoginResult> {
  const auth = supabase!.auth;
  const { data, error } = newAccount
    ? await auth.signUp({ email, password })
    : await auth.signInWithPassword({ email, password });
  if (error) throw error;
  // New accounts must click the link in their email first.
  if (!data.session) return 'check-email';

  await linkShop(data.session.user.id);
  await db.connect(connector);
  return 'ok';
}

// Link this phone to the logged-in person's online shop.
async function linkShop(userId: string) {
  const { data: member, error: memberError } = await supabase!
    .from('shop_members')
    .select('shop_id')
    .eq('user_id', userId)
    .limit(1)
    .maybeSingle();
  if (memberError) throw memberError;

  if (member) {
    // This account already has an online shop (made on another phone).
    // This phone's own data is replaced by the online shop's data.
    await db.disconnectAndClear();
    setShopId(member.shop_id);
  } else {
    // First phone for this account: make the online shop, using this
    // phone's shop name and currency. Everything on this phone goes up.
    const local = await db.getOptional<Shop>('SELECT * FROM shops LIMIT 1');
    const id = crypto.randomUUID();
    const { error: shopError } = await supabase!.from('shops').insert({
      id,
      name: local?.name ?? 'My Duka',
      currency: local?.currency ?? 'UGX',
      owner_id: userId,
    });
    if (shopError) throw shopError;
    setShopId(id);
  }
}

// Log out: stop syncing and empty this phone. The data stays safe online.
export async function logOut() {
  await db.disconnectAndClear();
  await supabase?.auth.signOut();
  setShopId(null);
  location.reload(); // start again as a fresh, offline phone
}

// Is someone logged in on this phone? (null when not)
export async function currentEmail(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.user.email ?? null;
}

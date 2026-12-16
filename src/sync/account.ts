import { db, setOnlineLogin, setShopId, shopId, LOCAL_SHOP_ID, markDemoCleared } from '../db/database';
import { supabase } from './supabase';
import { SupabaseConnector, clearRefusedChanges } from './connector';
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
    await refreshRole(data.session.user.id);
    linkProblem = '';
  } catch (error) {
    linkProblem = (error as Error).message;
    return;
  }
  await db.connect(connector, SYNC_OPTIONS);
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
  await refreshRole(data.session.user.id);
  await db.connect(connector, SYNC_OPTIONS);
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

  // A worker the owner added (More → Staff) with this email joins that shop.
  let joinShopId: string | null = member?.shop_id ?? null;
  if (!joinShopId) {
    const { data: invited, error: inviteError } = await supabase!.rpc('join_shop_by_invite');
    if (inviteError) throw inviteError;
    joinShopId = invited as string | null;
  }

  if (joinShopId) {
    // This account already has an online shop (made on another phone, or the
    // owner's shop for a worker). This phone's own data is replaced by it.
    await db.disconnectAndClear();
    setShopId(joinShopId);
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

// Remember this person's role in the shop ('owner' or 'cashier'), so the app
// shows the right screens. Offline, the last saved role is kept.
async function refreshRole(userId: string) {
  const { data, error } = await supabase!
    .from('shop_members')
    .select('role')
    .eq('shop_id', shopId())
    .eq('user_id', userId)
    .maybeSingle();
  if (error) return; // probably offline: keep the saved role
  if (!data) throw new Error('You are no longer a member of this shop. Ask the owner, or log out.');
  setOnlineLogin(data.role, userId);
}

// How PowerSync connects. Phones on slow networks can take longer than the
// default 30 seconds to get the first answer, so we wait up to 90 seconds.
const SYNC_OPTIONS = { connectTimeoutMs: 90_000 };

// Log out: stop syncing and empty this phone. The data stays safe online.
export async function logOut() {
  await db.disconnectAndClear();
  await supabase?.auth.signOut();
  setShopId(null);
  setOnlineLogin(null, null);
  clearRefusedChanges(); // old "not saved online" messages belong to the old login
  // Don't fill the emptied phone with demo sales again: that made it look
  // as if the shop's data was still here after logging out.
  markDemoCleared();
  location.reload(); // start again as a fresh, offline phone
}

// Is someone logged in on this phone? (null when not)
export async function currentEmail(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.user.email ?? null;
}

import { countryById } from '../lib/countries';
import {
  db,
  setOnlineLogin,
  setShopId,
  shopId,
  LOCAL_SHOP_ID,
  markDemoCleared,
  demoWasCleared,
  ensureShopAndOwner,
  isOnlineShop,
  isOtherLogin,
  onlineRole,
  onlineUserId,
} from '../db/database';
import { passwordRecovery, supabase } from './supabase';
import { checkBarcodeNames } from '../lib/barcodeNames';
import { SupabaseConnector, clearRefusedChanges } from './connector';
import type { Shop } from '../db/schema';
import { clearAccess, markWaiting, maySync, refreshAccess } from '../access/access';
import { t, tn } from '../i18n/i18n';
import { NEW_SHOP_RECEIPTS } from '../receipts/receiptSettings';
import { ensureOnlineOwner, ownerGetsShopId } from '../settings/settingsActions';
import { forgetStartList, saveSells, type Sells } from '../lib/meat';
import { reportError } from '../lib/errorReports';
import { forgetCart } from '../cart/keptCart';
import { setBusinessType, type BusinessType } from '../restaurant/restaurantActions';

const connector = new SupabaseConnector();

// If linking the phone to the online shop failed, why (shown on the More tab).
export let linkProblem = '';

// Start syncing (runs every time the app opens).
// If someone is logged in but this phone is not linked to the online shop yet
// (for example linking failed last time), try linking again first.
let started: Promise<void> = Promise.resolve();
export function startSync() {
  started = runSync();
  reconnectWhenBack();
  return started;
}

// Phones cut the sync connection when the app goes to the background, the
// screen turns off, or the network changes ("network error"). PowerSync
// retries by itself, but only after a wait. So when the app comes back to the
// front, or the phone gets internet again, reconnect straight away.
let listening = false;
function reconnectWhenBack() {
  if (listening || !supabase) return;
  listening = true;
  const reconnect = () => {
    if (document.visibilityState === 'visible' && navigator.onLine) connectIfNeeded();
  };
  document.addEventListener('visibilitychange', reconnect);
  window.addEventListener('online', reconnect);
  window.addEventListener('focus', reconnect);
}
function connectIfNeeded() {
  if (db.connected || db.currentStatus.connecting) return;
  if (!isOnlineShop() || !maySync()) return;
  connect().catch(() => {}); // PowerSync keeps retrying
}

// Asked now and then while the app is open, and when it comes back to the
// front: may this shop use the app? A shop approved meanwhile starts syncing
// here. Before, it opened and sold, but nothing went online until the app was
// left and opened once more.
export async function lookAgain(): Promise<void> {
  if (await refreshAccess()) connectIfNeeded();
}

// Wait until the start-up sync step above has finished (used by the More tab).
export function whenStarted() {
  return started;
}
async function runSync() {
  if (!supabase) return;
  // From a "new password" email: wait until the new password is set.
  if (passwordRecovery) return;
  const { data } = await supabase.auth.getSession();
  if (!data.session) return;
  // Another person's email link was opened on this phone. Their login can't send
  // this shop's changes, and the only way on was Log out, which deletes them. So
  // that login ends here, and More asks the owner to log in again.
  if (isOtherLogin(data.session.user.id)) return void (await signOutHere());
  try {
    if (shopId() === LOCAL_SHOP_ID) await linkShop(data.session.user.id);
    await refreshRole(data.session.user.id);
    await refreshAccess(); // offline: the saved answer is used
    linkProblem = '';
  } catch (error) {
    linkProblem = (error as Error).message;
    // A login with no shop (see NoShopYet): log it out, so the Welcome screen
    // shows again instead of a phone stuck half logged in.
    if (error instanceof NoShopYet || error instanceof KeptPhoneData) await signOutHere();
    if (error instanceof NotMemberAnymore) await leaveShop();
    return;
  }
  // A shop waiting for approval keeps its changes on the phone for now.
  // Not awaited: on a slow network connecting can take up to 90 seconds, and
  // the More tab waits for this start-up step before showing the login card.
  if (maySync()) connect().catch(() => {}); // PowerSync keeps retrying
}

// The owner removed this worker: the shop's data has already left this phone,
// so it showed an empty "My Shop". Go back to the Welcome screen and say why,
// unless changes still wait to go up (then Log out on the More tab asks first).
async function leaveShop() {
  if ((await db.getUploadQueueStats()).count > 0) return;
  await clearLogin(t('The shop owner removed this login from the shop. If that is a mistake, ask them to add your email again.'));
}

// Looks again now and then while the app stays open: a worker who was removed
// went on selling in an empty shop until the app was opened again, and those
// sales could never go online.
export async function checkStillMember() {
  if (!supabase || onlineRole() !== 'cashier' || !navigator.onLine) return;
  const { data } = await supabase.auth.getSession();
  if (!data.session || isOtherLogin(data.session.user.id)) return;
  try {
    await refreshRole(data.session.user.id);
  } catch (error) {
    if (error instanceof NotMemberAnymore) await leaveShop();
  }
}

// "Forgot the PIN?" on the owner's phone: the password of the login on this
// phone shows it is the owner. (Before, a forgotten owner PIN could not be
// changed at all: a cashier's screen has no settings and no Log out.)
export async function isOwnersPassword(password: string): Promise<boolean> {
  const email = await currentEmail();
  if (!supabase || !email || onlineRole() !== 'owner') return false;
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error?.message === 'Invalid login credentials') return false;
  if (error) throw error;
  return data.user?.id === onlineUserId();
}

// "Check again" on the waiting and locked screens: ask for the shop's dates,
// and start syncing if the shop was just approved.
export async function checkAccessAgain(): Promise<boolean> {
  const ok = await refreshAccess();
  if (ok && maySync() && !db.connected) await connect();
  return ok;
}

// 'check-email-again': this email was used before but never confirmed. A new
// email was sent, and the password typed the first time is still the one.
export type LoginResult = 'ok' | 'check-email' | 'check-email-again';

// The email already has an account, with another password than the one typed.
export class AccountExists extends Error {
  constructor() {
    super('User already registered'); // put in plain words by errorText
  }
}

// What a new owner typed when signing up: kept on the phone until their shop
// is made online (after they confirm their email, if Supabase asks for that).
const NEW_SHOP_KEY = 'dukaan.newShop';
// country: 'UG', 'SO'... picked when making the shop; it sets the money and ways to pay.
export type NewShop = { name: string; phone: string; businessType?: BusinessType; country?: string; sells?: Sells };

// Log in (or create an account), then link this phone to the online shop.
export async function logIn(
  email: string,
  password: string,
  newAccount: boolean,
  newShop?: NewShop,
): Promise<LoginResult> {
  const auth = supabase!.auth;
  if (newShop) localStorage.setItem(NEW_SHOP_KEY, JSON.stringify({ ...newShop, email }));
  let { data, error } = newAccount
    ? await auth.signUp({ email, password })
    : await auth.signInWithPassword({ email, password });
  // The email already has an account (e.g. made as a worker, or on another
  // phone): log in with it instead. When emails must be confirmed, Supabase
  // doesn't say so: it answers as if an account was made, with an empty list of
  // identities, and changes nothing. The app said "Account made", and then the
  // new password was refused.
  const taken = error ? /already registered/i.test(error.message) : !data.session && data.user?.identities?.length === 0;
  if (newAccount && taken) {
    ({ data, error } = await auth.signInWithPassword({ email, password }));
    if (error?.message === 'Invalid login credentials') throw new AccountExists();
  }
  if (error) throw error;
  // New accounts must click the link in their email first.
  if (!data.session) return usedBefore(data.user) ? 'check-email-again' : 'check-email';
  localStorage.setItem(EMAIL_KEY, email);

  try {
    await finishLogin(data.session.user.id);
  } catch (problem) {
    // This login has no shop to open (or the person kept this phone's data):
    // don't leave the phone half logged in.
    if (problem instanceof NoShopYet || problem instanceof KeptPhoneData) await signOutHere();
    throw problem;
  }
  return 'ok';
}

// Signed up before with this email, without tapping the link in it: the account
// is older than the email just sent.
function usedBefore(user: { created_at?: string; confirmation_sent_at?: string } | null) {
  if (!user?.created_at || !user.confirmation_sent_at) return false;
  return Date.parse(user.confirmation_sent_at) - Date.parse(user.created_at) > 30_000;
}

// The person chose to keep this phone's data instead of logging in to another shop.
class KeptPhoneData extends Error {}

// Logging in to a shop that is already online replaces this phone's data.
// Fine for the demo, but sales typed on this phone (after clearing the demo,
// or not yet sent from another online shop) would be lost: ask first.
async function okToReplacePhoneData(): Promise<boolean> {
  let count = 0;
  if (isOnlineShop()) count = (await db.getUploadQueueStats()).count;
  else if (demoWasCleared()) {
    const row = await db.get<{ n: number }>(
      'SELECT (SELECT count(*) FROM sales) + (SELECT count(*) FROM credit_entries) + (SELECT count(*) FROM stock_moves) + (SELECT count(*) FROM orders) + (SELECT count(*) FROM expenses) AS n',
    );
    count = row.n;
  }
  if (count === 0) return true;
  return window.confirm(
    t('This login opens a shop that is already online. The sales, stock and credit on this phone that are not online will be deleted.\n\nLog in anyway?'),
  );
}

// A login that is not in any shop yet, and no new shop was typed: a worker
// whose owner hasn't added their email yet. No empty shop is made for them.
class NoShopYet extends Error {}

// The login was in this shop, but no longer is (the owner removed the worker).
class NotMemberAnymore extends Error {}

// After logging in: link this phone to the shop and start syncing.
async function finishLogin(userId: string) {
  await linkShop(userId);
  await refreshRole(userId);
  await refreshAccess();
  if (maySync()) await connect();
}

// "Forgot password?": Supabase emails a link that opens the app on the
// "Set a new password" screen.
export async function sendPasswordEmail(email: string) {
  const { error } = await supabase!.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/` });
  if (error) throw error;
}

// The "Set a new password" screen: save it, then carry on logged in.
export async function setNewPassword(password: string) {
  const { data } = await supabase!.auth.getSession();
  if (!data.session) throw new Error(t('This link has expired. Go back and tap "Forgot password?" again.'));
  const { error } = await supabase!.auth.updateUser({ password });
  if (error) throw error;
  if (!isOnlineShop()) await finishLogin(data.session.user.id);
}

// Link this phone to the logged-in person's online shop.
async function linkShop(userId: string) {
  const { data: login } = await supabase!.auth.getSession();
  const typed = pendingNewShop(login.session?.user.email);
  const { data: members, error: memberError } = await supabase!.from('shop_members').select('shop_id, role').eq('user_id', userId);
  if (memberError) throw memberError;
  const own = members.find((m) => m.role === 'owner')?.shop_id as string | undefined;
  const worksIn = members.find((m) => m.role !== 'owner')?.shop_id as string | undefined;

  // A worker the owner added (More → Staff) with this email joins that shop.
  // Also when they first made a shop of their own by mistake (sign-up starts
  // with "Create your shop"): while that one is not approved it is empty, and
  // they were stuck waiting in it although the owner had added them.
  let joinShopId: string | null = own ?? worksIn ?? null;
  if (!own || !(await wasApproved(own))) {
    if (worksIn) joinShopId = worksIn;
    else {
      const { data: invited, error: inviteError } = await supabase!.rpc('join_shop_by_invite');
      if (inviteError) throw inviteError;
      joinShopId = (invited as string | null) ?? joinShopId;
    }
  }
  // Nothing to join and no shop typed on this phone: making an empty "My Shop"
  // here left workers stuck in a shop of their own, waiting for approval.
  if (!joinShopId && !typed) {
    throw new NoShopYet(
      t('This login is not in a shop yet: {email}. Workers: ask your shop owner to check that More → Staff has exactly this email, and that their phone is online. Then log in again. Owners: tap Create account and type your shop.', { email: login.session?.user.email ?? '' }),
    );
  }

  if (joinShopId && joinShopId === shopId()) {
    // Logging in again on a phone that is already linked to this shop (its
    // login had ended). Keep everything on the phone: changes not yet online
    // go up once syncing starts again.
  } else if (joinShopId) {
    // This account already has an online shop (made on another phone, or the
    // owner's shop for a worker). This phone's own data is replaced by it.
    // Real sales on this phone that are not online yet would be lost: ask first.
    if (!(await okToReplacePhoneData())) throw new KeptPhoneData(t('Login stopped. Nothing on this phone was deleted.'));
    await db.disconnectAndClear();
    setShopId(joinShopId);
    forgetStartList(); // an answer typed for another shop
    markDemoCleared(); // the online shop is real: hide "Clear demo data"
  } else {
    // First phone for this account: make the online shop, using this
    // phone's shop name and currency. Everything on this phone goes up.
    // A new shop waits for MarketPro to approve it (see shop_access online).
    const local = await db.getOptional<Shop>('SELECT * FROM shops LIMIT 1');
    const id = crypto.randomUUID();
    // The country picked on the Welcome screen sets the money and ways to pay.
    const country = countryById(typed?.country);
    const money = country
      ? { country: country.id, currency: country.currency, extra_currencies: JSON.stringify(country.extras), pay_methods: JSON.stringify(country.methods) }
      : { currency: local?.currency ?? 'UGX' };
    // Most owners never found the switch: new shops can give WhatsApp receipts
    // from the start. A choice already made on this phone is kept.
    const receipt = local?.receipt ?? JSON.stringify(NEW_SHOP_RECEIPTS);
    const { error: shopError } = await supabase!.from('shops').insert({
      id,
      name: typed?.name || local?.name || 'My Shop',
      phone: typed?.phone || null,
      ...money,
      business_type: typed?.businessType ?? local?.business_type ?? 'shop',
      receipt,
      owner_id: userId,
    });
    if (shopError) throw shopError;
    // Before logging in, the app only shows the Welcome screen, so all that
    // is on this phone is the demo (fake products, clients and sales). Start
    // the new shop empty, so the demo never goes up into a real shop.
    // (A phone whose owner cleared the demo and typed real data keeps it.)
    if (!demoWasCleared()) {
      await db.disconnectAndClear();
      markDemoCleared();
      await ensureShopAndOwner();
    }
    await db.execute('UPDATE shops SET receipt = ? WHERE id = ?', [receipt, LOCAL_SHOP_ID]);
    // Use the typed name on this phone too (it goes up once approved).
    if (typed?.name) await db.execute('UPDATE shops SET name = ? WHERE id = ?', [typed.name, LOCAL_SHOP_ID]);
    if (country)
      await db.execute('UPDATE shops SET country = ?, currency = ?, extra_currencies = ?, pay_methods = ? WHERE id = ?', [
        country.id, country.currency, JSON.stringify(country.extras), JSON.stringify(country.methods), LOCAL_SHOP_ID,
      ]);
    // A restaurant also gets its tables straight away.
    if (typed?.businessType) await setBusinessType(typed.businessType, LOCAL_SHOP_ID);
    await ownerGetsShopId(id);
    // "What do you sell?": a meat shop gets its ready list once it is approved.
    saveSells(typed?.businessType === 'restaurant' ? null : (typed?.sells ?? null));
    setShopId(id);
    // A new shop waits for approval. Saved now, so the phone keeps its changes
    // even if asking online for the shop's dates fails in a moment.
    markWaiting();
  }
  // The shop is open: what was typed at sign-up is done with. Left here, it
  // made a second shop later, for a worker who logged in on this phone.
  localStorage.removeItem(NEW_SHOP_KEY);
  // Known from here on, also when asking for the role fails in a moment.
  if (onlineUserId() !== userId) setOnlineLogin(joinShopId && joinShopId !== own ? 'cashier' : 'owner', userId);
}

async function wasApproved(id: string): Promise<boolean> {
  const { data, error } = await supabase!.rpc('my_shop_access', { p_shop_id: id });
  if (error) throw error;
  return !!(data as { approved_at?: string | null } | null)?.approved_at;
}

// The shop typed at sign-up with this login's email. Another person's login on
// the same phone must not get it.
function pendingNewShop(email?: string): NewShop | null {
  try {
    const typed: (NewShop & { email?: string }) | null = JSON.parse(localStorage.getItem(NEW_SHOP_KEY) ?? 'null');
    if (typed?.email && email && typed.email.toLowerCase() !== email.toLowerCase()) return null;
    return typed;
  } catch {
    return null;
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
  if (!data) throw new NotMemberAnymore(t('You are no longer a member of this shop. Ask the owner, or log out.'));
  setOnlineLogin(data.role, userId);
}

// Everything from this phone is online, and everything online is on this
// phone. Changing the shop's money needs it: a sale that has not arrived here
// yet would keep its old number. (A phone that is not online at all: true.)
export async function isUpToDate(): Promise<boolean> {
  if (!isOnlineShop()) return true;
  const status = db.currentStatus;
  if (!navigator.onLine || !status.connected || status.dataFlowStatus.downloading || status.dataFlowStatus.uploading) return false;
  return (await db.getUploadQueueStats()).count === 0;
}

// How PowerSync connects. Phones on slow networks can take longer than the
// default 30 seconds to get the first answer, so we wait up to 90 seconds.
const SYNC_OPTIONS = { connectTimeoutMs: 90_000 };

function connect() {
  // Not awaited: it waits until the shop's data is on this phone.
  db.waitForFirstSync().then(() => (isOnlineShop() && onlineRole() === 'owner' ? ensureOnlineOwner() : undefined)).catch((error) => reportError(error, 'sync', 'Owner row'));
  db.waitForFirstSync().then(checkBarcodeNames).catch(() => {});
  return db.connect(connector, SYNC_OPTIONS);
}

// Ends the login on this phone only. Without 'local', Supabase ends it on every
// phone of this person (the owner's other phone stopped sending its sales), and
// with no internet it does not end it here at all.
const signOutHere = () => supabase?.auth.signOut({ scope: 'local' });

// Log out: stop syncing and empty this phone. The data stays safe online.
// Changes that have not gone online yet would be lost, so ask first.
export async function logOut() {
  const { count } = await db.getUploadQueueStats();
  if (
    count > 0 &&
    !window.confirm(
      tn(
        count,
        '1 change has not gone online yet. Logging out now deletes it from this phone.\n\nConnect to the internet and wait for "Up to date" first.\n\nLog out anyway?',
        '{n} changes have not gone online yet. Logging out now deletes them from this phone.\n\nConnect to the internet and wait for "Up to date" first.\n\nLog out anyway?',
      ),
    )
  ) {
    return;
  }
  await clearLogin();
}

// Empties this phone and logs out. `note` is shown on the Welcome screen.
async function clearLogin(note = '') {
  if (note) localStorage.setItem(LOGOUT_NOTE_KEY, note);
  await db.disconnectAndClear();
  await signOutHere();
  setShopId(null);
  setOnlineLogin(null, null);
  localStorage.removeItem(EMAIL_KEY);
  clearAccess();
  forgetStartList();
  clearRefusedChanges(); // old "not saved online" messages belong to the old login
  forgetCart(); // a sale being rung up in the old shop, and the table it was for
  // Don't fill the emptied phone with demo sales again: that made it look
  // as if the shop's data was still here after logging out.
  markDemoCleared();
  location.reload(); // start again as a fresh, offline phone
}

// Why the phone was logged out by itself, shown once on the Welcome screen.
const LOGOUT_NOTE_KEY = 'dukaan.logoutNote';
export const logoutNote = () => localStorage.getItem(LOGOUT_NOTE_KEY) ?? '';
export const forgetLogoutNote = () => localStorage.removeItem(LOGOUT_NOTE_KEY);

// Log out while the shop is still waiting for approval. Nothing has gone
// online yet, so this phone's data is kept (logOut above would delete it).
export async function logOutWhileWaiting() {
  await signOutHere();
  setShopId(null);
  setOnlineLogin(null, null);
  localStorage.removeItem(EMAIL_KEY);
  clearAccess();
  location.reload();
}

// The email of the login on this phone, saved so the More tab can still show
// it (and Log out) when the login itself has ended or can't be checked.
const EMAIL_KEY = 'dukaan.email';

// The email Supabase saved with its last login on this phone, if any.
function savedSessionEmail(): string | null {
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !/^sb-.*-auth-token$/.test(key)) continue;
    try {
      const email = JSON.parse(localStorage.getItem(key) ?? 'null')?.user?.email;
      if (email) return email;
    } catch {
      // not readable: try the next one
    }
  }
  return null;
}

// Is someone logged in on this phone? (null when not)
// A phone that is linked to an online shop counts as logged in even when its
// login has ended (or can't be renewed right now, e.g. on a weak network), so
// the More tab still shows the account and Log out, not the login form.
export async function currentEmail(): Promise<string | null> {
  if (!supabase) return null;
  const user = (await supabase.auth.getSession()).data.session?.user;
  const email = user?.email;
  if (email && !isOtherLogin(user.id)) {
    localStorage.setItem(EMAIL_KEY, email);
    return email;
  }
  if (!isOnlineShop()) return null;
  return localStorage.getItem(EMAIL_KEY) ?? savedSessionEmail() ?? '';
}

// Is the login on this phone still working? (false when it has ended)
export async function loginWorks(): Promise<boolean> {
  if (!supabase) return false;
  return Boolean((await supabase.auth.getSession()).data.session);
}

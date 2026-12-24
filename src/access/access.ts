import { isOnlineShop, shopId } from '../db/database';
import { onlineConfigured, supabase } from '../sync/supabase';

// Is this shop allowed to use the app? MarketPro approves every new shop,
// approval starts a free month, and after that the shop pays monthly.
// The dates live online (table shop_access); the last answer is saved on the
// phone so the lock still works offline.

const ACCESS_KEY = 'dukaan.access';
const ADMIN_KEY = 'dukaan.isAdmin';

// Days before the end when the reminder appears on the Sell screen.
export const REMIND_DAYS = 5;

type Saved = {
  shopId: string;
  approvedAt: string | null;
  paidUntil: string | null;
  lastPaidAt: string | null;
  rejected: boolean;
  // Server clock minus phone clock, so a phone with a wrong date still
  // locks at the right time.
  clockOffsetMs: number;
};

function saved(): Saved | null {
  try {
    const value = JSON.parse(localStorage.getItem(ACCESS_KEY) ?? 'null') as Saved | null;
    return value && value.shopId === shopId() ? value : null;
  } catch {
    return null;
  }
}

export function clearAccess() {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(ADMIN_KEY);
}

// True when this login may open the admin page.
export const isAdmin = () => localStorage.getItem(ADMIN_KEY) === '1';

// Ask the online database for this shop's dates, and save them.
// Returns false when it couldn't ask (e.g. no internet): the saved answer stays.
export async function refreshAccess(): Promise<boolean> {
  if (!supabase || !isOnlineShop()) return false;
  const asked = Date.now();
  const { data, error } = await supabase.rpc('my_shop_access', { p_shop_id: shopId() });
  if (error || !data) return false;
  const row = data as {
    approved_at: string | null;
    paid_until: string | null;
    last_paid_at: string | null;
    rejected: boolean;
    is_admin: boolean;
    now: string;
  };
  // The phone slept, or its clock was changed, while waiting for the answer: the
  // time in it is old. The dates are still good; keep what was known of the clock.
  const slow = Math.abs(Date.now() - asked) > 60_000;
  if (!slow) measured = { offsetMs: new Date(row.now).getTime() - Date.now(), started: clockStart() };
  const value: Saved = {
    shopId: shopId(),
    approvedAt: row.approved_at,
    paidUntil: row.paid_until,
    lastPaidAt: row.last_paid_at,
    rejected: row.rejected,
    clockOffsetMs: slow ? (saved()?.clockOffsetMs ?? 0) : measured!.offsetMs,
  };
  localStorage.setItem(ACCESS_KEY, JSON.stringify(value));
  localStorage.setItem(ADMIN_KEY, row.is_admin ? '1' : '0');
  return true;
}

// How far this phone's clock was from the online one, asked since the app
// opened. `started` is when the app opened, by the phone's clock: when that
// moves, someone changed the clock, and the answer is no longer true.
let measured: { offsetMs: number; started: number } | null = null;
const clockStart = () => Date.now() - performance.now();
const WRONG_CLOCK_MS = 10 * 60_000;

// The right time, when this phone's clock is wrong: its sales would go under
// the wrong day on every phone's Report. null = the clock is fine, or not known.
export function rightTimeIfWrong(): Date | null {
  if (!measured || Math.abs(clockStart() - measured.started) > 60_000) return null;
  return Math.abs(measured.offsetMs) > WRONG_CLOCK_MS ? new Date(Date.now() + measured.offsetMs) : null;
}

// A shop just made on this phone: save "waiting for approval" straight away.
export function markWaiting() {
  const value: Saved = { shopId: shopId(), approvedAt: null, paidUntil: null, lastPaidAt: null, rejected: false, clockOffsetMs: 0 };
  localStorage.setItem(ACCESS_KEY, JSON.stringify(value));
}

export type Access =
  // No account needed (online backup isn't set up in this version of the app).
  | { kind: 'open' }
  // Not logged in yet: show the Welcome screen.
  | { kind: 'logged-out' }
  | { kind: 'waiting' }
  | { kind: 'rejected' }
  // Using the app. daysLeft is shown in the reminder near the end.
  | { kind: 'active'; paidUntil: Date | null; daysLeft: number | null; freeMonth: boolean }
  | { kind: 'ended'; paidUntil: Date };

const DAY = 24 * 60 * 60 * 1000;

// Where this phone stands right now.
export function currentAccess(): Access {
  if (!onlineConfigured) return { kind: 'open' };
  if (!isOnlineShop()) return { kind: 'logged-out' };
  const s = saved();
  // A phone linked before approval existed, that hasn't been online since:
  // let it keep working until it can ask.
  if (!s) return { kind: 'active', paidUntil: null, daysLeft: null, freeMonth: false };
  if (s.rejected) return { kind: 'rejected' };
  if (!s.approvedAt || !s.paidUntil) return { kind: 'waiting' };
  const paidUntil = new Date(s.paidUntil);
  const msLeft = paidUntil.getTime() - (Date.now() + s.clockOffsetMs);
  if (msLeft <= 0) return { kind: 'ended', paidUntil };
  return { kind: 'active', paidUntil, daysLeft: Math.ceil(msLeft / DAY), freeMonth: !s.lastPaidAt };
}

// May this phone send its changes online? (Waiting shops keep them on the
// phone until approval, so nothing is refused and lost.)
export function maySync(): boolean {
  const a = currentAccess();
  return a.kind === 'active' || a.kind === 'ended';
}

// ---------- Admin page ----------

export type AdminShop = {
  shop_id: string;
  name: string;
  phone: string | null;
  owner_email: string | null;
  created_at: string;
  approved_at: string | null;
  paid_until: string | null;
  last_paid_at: string | null;
  rejected: boolean;
  business_type?: string | null; // 'shop' or 'restaurant' (empty before the restaurant migration)
};

export async function adminShops(): Promise<AdminShop[]> {
  const { data, error } = await supabase!.rpc('admin_shops');
  if (error) throw error;
  return data as AdminShop[];
}

export async function adminAction(action: 'approve' | 'reject' | 'add_month' | 'lock', id: string) {
  const name = { approve: 'admin_approve_shop', reject: 'admin_reject_shop', add_month: 'admin_add_month', lock: 'admin_lock_shop' }[action];
  const { error } = await supabase!.rpc(name, { p_shop_id: id });
  if (error) throw error;
}

// Give any login (shop owner or worker) a new password, for when the
// "Forgot password?" email doesn't arrive. Also confirms their email.
export async function adminSetPassword(email: string, password: string) {
  const { error } = await supabase!.rpc('admin_set_password', { p_email: email.trim(), p_password: password });
  if (error) throw error;
}

// The barcode names shops share (admin page → Barcode names).
export type AdminBarcodeName = {
  barcode: string; // 14 digits
  name: string; // what phones get
  shop_name: string | null; // what the shops call it
  shops: number;
  fixed: boolean; // the admin corrected it
  hidden: boolean;
};

export async function adminBarcodeNames(search = ''): Promise<AdminBarcodeName[]> {
  const { data, error } = await supabase!.rpc('admin_barcode_names', { p_search: search });
  if (error) throw error;
  return data as AdminBarcodeName[];
}

// name '' = use the shops' own name.
export async function adminSetBarcodeName(barcode: string, name: string, hidden: boolean) {
  const { error } = await supabase!.rpc('admin_set_barcode_name', { p_barcode: barcode, p_name: name, p_hidden: hidden });
  if (error) throw error;
}

// One error report from a phone (admin page → Problems from phones).
export type AppError = {
  id: string;
  created_at: string;
  happened_at: string | null;
  shop_id: string | null;
  shop_name: string | null;
  kind: string;
  message: string;
  stack: string | null;
  app_version: string | null;
  page: string | null;
  user_agent: string | null;
  times: number;
};

export async function adminAppErrors(days = 7): Promise<AppError[]> {
  const { data, error } = await supabase!.rpc('admin_app_errors', { p_days: days });
  if (error) throw error;
  return data as AppError[];
}

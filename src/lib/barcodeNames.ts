// Barcode names shared between shops.
//
// When one shop names a barcode, the online database keeps that name for all
// shops (only the barcode and the name, see
// supabase/migrations/20270109000000_shared_barcode_names.sql). Each phone
// keeps a copy of the list in its own database, so a scan finds the name with
// no internet too. After the first time only new and changed names come down.
//
// The name is only a suggestion: the New product form fills it in and the shop
// can change it. Until that SQL file is run online, nothing happens here.
import { db, isOnlineShop, shopId } from '../db/database';
import { supabase } from '../sync/supabase';

// A real product barcode as 14 digits (scanners read the same packet as 12 or
// 13 digits), or null when it is not shared: the wrong length, a wrong check
// digit, or a number range for use inside one shop (own labels, scales).
// The same rules as shared_barcode_key() in the online database.
export function sharedBarcodeKey(barcode: string): string | null {
  const code = barcode.trim();
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return null;
  const key = code.padStart(14, '0');
  const total = [...key].reduce((sum, digit, i) => sum + Number(digit) * (i % 2 === 0 ? 3 : 1), 0);
  if (total % 10 !== 0 || /^0+$/.test(key)) return null;
  if (code.length === 8 ? /^[02]/.test(code) : /^(02|04|05|2|98|99)/.test(key.slice(1))) return null;
  return key;
}

// The ways scanners write one packet's barcode: a 12-digit code is also read as
// 13 digits with a 0 in front. The camera and a USB scanner can differ, so the
// shop's own products are looked up by all of them. Always 4, the code first.
export function sameBarcodes(barcode: string): string[] {
  const code = barcode.trim();
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return [code, code, code, code];
  const digits = code.replace(/^0+/, '');
  const forms = [8, 12, 13, 14].filter((n) => n >= digits.length).map((n) => digits.padStart(n, '0'));
  return [code, ...forms.filter((f) => f !== code), code, code, code].slice(0, 4);
}

// This row of the phone's list is not a name: it remembers how far the phone
// has downloaded. It is in the same table so logging out empties both.
const CURSOR = 'cursor';
const PAGE = 1000; // the online function sends at most this many at a time
const CHECK_AGAIN_MS = 6 * 60 * 60_000;

type SharedName = { barcode: string; name: string | null; changed_at: string };

let running: Promise<void> | null = null;
let lastCheck = 0;
let lastShop = ''; // logging in to another shop starts with an empty list

// Gets the names that changed since last time. Never throws: with no internet
// the phone keeps the list it has.
export function refreshBarcodeNames(): Promise<void> {
  running ??= download()
    .catch(() => {})
    .finally(() => {
      running = null;
    });
  return running;
}

async function download() {
  if (!supabase || !isOnlineShop() || !navigator.onLine) return;
  // A restaurant has no barcodes: don't spend its data on the list.
  const shop = await db.getOptional<{ business_type: string | null }>('SELECT business_type FROM shops WHERE id = ?', [shopId()]);
  if (shop?.business_type === 'restaurant') return;
  for (;;) {
    const cursor = await db.getOptional<{ name: string; changed_at: string }>(
      'SELECT name, changed_at FROM barcode_names WHERE id = ?',
      [CURSOR],
    );
    const { data, error } = await supabase.rpc('shared_barcode_names', {
      p_since: cursor?.changed_at ?? null,
      p_after: cursor?.name ?? '',
    });
    if (error) return;
    const rows = data as SharedName[];
    lastCheck = Date.now();
    lastShop = shopId();
    if (!rows.length) return;
    const last = rows[rows.length - 1];
    await db.writeTransaction(async (tx) => {
      const save = 'INSERT OR REPLACE INTO barcode_names (id, name, changed_at) VALUES (?, ?, ?)';
      for (const r of rows) {
        if (r.name) await tx.execute(save, [r.barcode, r.name, r.changed_at]);
        else await tx.execute('DELETE FROM barcode_names WHERE id = ?', [r.barcode]);
      }
      await tx.execute(save, [CURSOR, last.barcode, last.changed_at]);
    });
    if (rows.length < PAGE) return;
  }
}

// The name other shops gave this barcode, or null. Looks on the phone first,
// then asks online for names added since the last download.
export async function findBarcodeName(barcode: string): Promise<string | null> {
  const key = sharedBarcodeKey(barcode);
  if (!key || !isOnlineShop()) return null;
  const look = async () =>
    (await db.getOptional<{ name: string }>('SELECT name FROM barcode_names WHERE id = ?', [key]))?.name ?? null;
  const known = await look();
  if (known) return known;
  await refreshBarcodeNames();
  return look();
}

// Gets the list when this shop's is old or not here yet. Also called when a
// phone has just logged in, so it is there before the internet goes.
export function checkBarcodeNames() {
  if (lastShop !== shopId() || Date.now() - lastCheck > CHECK_AGAIN_MS) void refreshBarcodeNames();
}

// Keeps the list fresh: when the app opens, when the internet comes back, and
// a few times a day while it stays open. Call once.
export function startBarcodeNames() {
  const check = checkBarcodeNames;
  window.addEventListener('online', check);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
  check();
}

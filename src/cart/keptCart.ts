import { onlineUserId, shopId } from '../db/database';
import type { CartLine } from './useCart';

// A phone closes an app in the background by itself, and then what is kept for
// the tab (sessionStorage) is gone: the cashier came back to an empty cart. So
// a second copy is kept on the phone, and put back when the app opens again.
//
// Only for the same shop and the same person, and not a cart from yesterday.
// On a computer the app can be open in two tabs: only one of them (the one that
// holds the lock) keeps its cart here, so one cart is never sold in both.

export const CART_KEY = 'dukaan.cart';
export const SAVING_KEY = 'dukaan.savingSale'; // the id of the sale this cart is being saved as
export const ADDING_KEY = 'dukaan.addingTo'; // the restaurant order these dishes are for
const KEPT_KEY = 'dukaan.keptCart';
const PARTS = [CART_KEY, SAVING_KEY, ADDING_KEY];
const KEEP_MS = 12 * 60 * 60_000;

type Kept = { who: string; at: number; parts: Record<string, string> };
const who = () => [shopId(), onlineUserId() ?? '', localStorage.getItem('dukaan.staffId') ?? ''].join('|');

let mine = false; // this tab holds the lock

// Copies the tab's cart to the phone, or forgets it there when it is empty.
export function keepCart() {
  if (!mine) return;
  try {
    const cart = sessionStorage.getItem(CART_KEY);
    if (!cart) return localStorage.removeItem(KEPT_KEY);
    const parts: Kept['parts'] = {};
    for (const key of PARTS) {
      const value = sessionStorage.getItem(key);
      if (value) parts[key] = value;
    }
    // Without the photos, which are big: they are read from the products again.
    const lines = (JSON.parse(cart) as CartLine[]).map((l) => ({ ...l, product: { ...l.product, photo: null } }));
    parts[CART_KEY] = JSON.stringify(lines);
    localStorage.setItem(KEPT_KEY, JSON.stringify({ who: who(), at: Date.now(), parts } satisfies Kept));
  } catch {
    // Full or not allowed. An older cart must not come back in its place.
    try {
      localStorage.removeItem(KEPT_KEY);
    } catch {
      // not allowed at all: nothing was kept either
    }
  }
}

export function forgetCart() {
  for (const key of PARTS) sessionStorage.removeItem(key);
  localStorage.removeItem(KEPT_KEY);
}

// Before the app is drawn: puts the kept cart back, if this tab has none.
export async function restoreCart() {
  await takeLock();
  if (!mine) return;
  try {
    if (!sessionStorage.getItem(CART_KEY)) {
      const kept = JSON.parse(localStorage.getItem(KEPT_KEY) ?? 'null') as Kept | null;
      const age = Date.now() - (kept?.at ?? 0);
      if (kept && kept.who === who() && age >= 0 && age < KEEP_MS) {
        for (const key of PARTS) if (kept.parts[key]) sessionStorage.setItem(key, kept.parts[key]);
      }
    }
  } catch {
    // unreadable: start with an empty cart
  }
  keepCart();
}

// The lock is held until the tab closes. When another tab has it, don't wait for
// that one: this tab opens with its own cart, and keeps it once the other closes.
function takeLock(): Promise<void> {
  if (!navigator.locks) {
    mine = true; // an old phone: the app is open once
    return Promise.resolve();
  }
  return new Promise((ready) => {
    setTimeout(ready, 1000);
    navigator.locks
      .request('dukaan.cart', () => {
        mine = true;
        ready();
        return new Promise(() => {});
      })
      .catch(() => ready());
  });
}

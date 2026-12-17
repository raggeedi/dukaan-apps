import { CURRENCY_INFO, currencyCode, setCurrency } from './money';
import { setEnabledMethods } from './payments';
import type { Shop } from '../db/schema';

// The shop's money settings, read once from the shop row by App.tsx so every
// screen can use them without its own query:
//   extras:    other money the shop also takes (e.g. ['SLSH'])
//   perDollar: today's rates, "how many for $1" (e.g. { SLSH: 8500 })
let extras: string[] = [];
let perDollar: Record<string, number> = {};
let customCategories: string[] = [];

// JSON text saved in a shop column → a value (or the fallback if empty or broken).
export function readJson<T>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

export function applyShopSettings(shop: Shop | undefined) {
  setCurrency(shop?.currency ?? 'UGX');
  setEnabledMethods(readJson<string[] | null>(shop?.pay_methods, null));
  extras = readJson<string[]>(shop?.extra_currencies, []).filter((c) => c !== shop?.currency && c in CURRENCY_INFO);
  perDollar = readJson<Record<string, number>>(shop?.rates, {});
  customCategories = readJson<string[]>(shop?.categories, []);
}

// Other money this shop takes, only those that can be worked out from the
// rates typed in (each money needs its "$1 = ..." rate; the dollar is always 1).
const hasRate = (c: string) => c === 'USD' || perDollar[c] > 0;
export const extraCurrencies = () => (hasRate(currencyCode()) ? extras.filter(hasRate) : []);
export const ratesPerDollar = () => perDollar;
// Categories the owner added (on top of the ready-made ones).
export const shopCategories = () => customCategories;

import { currencyCode, setCurrency } from './money';
import { countryById, countryOfShop } from './countries';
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
  // Somalia and Somaliland: cash can always be dollars or the local shilling,
  // whichever of the two the prices are in.
  const country = countryById(countryOfShop(shop));
  const pair = country && country.extras.length > 0 ? [country.currency, ...country.extras] : [];
  const saved = readJson<string[]>(shop?.extra_currencies, []);
  extras = [...new Set([...saved, ...pair])].filter((c) => c !== shop?.currency);
  perDollar = readJson<Record<string, number>>(shop?.rates, {});
  customCategories = readJson<string[]>(shop?.categories, []);
}

// Other money this shop takes, only those that can be worked out from the
// rates typed in (each money needs its "$1 = ..." rate; the dollar is always 1).
export const hasRate = (c: string) => c === 'USD' || perDollar[c] > 0;
export const extraCurrencies = () => (hasRate(currencyCode()) ? extras.filter(hasRate) : []);
// Every other money the shop takes, also those still waiting for a rate.
export const otherCurrencies = () => extras;
export const ratesPerDollar = () => perDollar;
// A rate typed at checkout is used at once (the shop row is saved too).
export function setRatesPerDollar(rates: Record<string, number>) {
  perDollar = { ...perDollar, ...rates };
}
// Categories the owner added (on top of the ready-made ones).
export const shopCategories = () => customCategories;

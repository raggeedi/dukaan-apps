import { convert, currencyCode, setCurrency } from './money';
import { countryById, countryOfShop } from './countries';
import { setEnabledMethods } from './payments';
import type { Shop } from '../db/schema';
import { readReceiptSettings, setReceiptSettings } from '../receipts/receiptSettings';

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
  setReceiptSettings(readReceiptSettings(shop?.receipt));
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

// Usual rates, "how many for $1", for demo data when the owner typed none.
export const USUAL_PER_DOLLAR: Record<string, number> = {
  UGX: 3700, KES: 129, TZS: 2500, RWF: 1400, ETB: 130, BDT: 120, SOS: 26000, SLSH: 8500,
};

// Demo prices are written in Uganda shillings (a plate of rice 5,000). This
// turns one into the shop's money with a round number: 5,000 UGX → $1.40 in a
// dollar shop, Sh.So 35,000 in a Somali shilling shop.
export function demoAmount(ugx: number): number {
  const code = currencyCode();
  if (code === 'UGX') return ugx;
  const amount = convert(ugx, 'UGX', code, { ...USUAL_PER_DOLLAR, ...perDollar });
  if (amount <= 0) return ugx;
  const step = 10 ** Math.max(0, Math.floor(Math.log10(amount)) - 1); // keep 2 digits
  return Math.max(step, Math.round(amount / step) * step);
}

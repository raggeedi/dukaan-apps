// Money in the app.
//
// Every amount is saved as a WHOLE number in the currency's smallest unit:
//   - shillings, francs, taka have no cents: 5500 means UGX 5,500
//   - the US dollar has cents: 650 means $6.50
// So the database only ever holds whole numbers, and a price typed as "6.50"
// is saved as 650 (see toMinor). formatMoney does the opposite for showing.
//
// The shop has one main money (prices, totals, reports and the credit book are
// all in it). It may also take other money at the counter, at a rate the owner
// types every day (see lib/countries.ts and the checkout).
import { latinDigits } from './typedNumbers';

// Every money the app knows, with its sign and how many cents it has.
// `sign` is what goes before the number: "$" for the dollar, a short code for
// the rest. The Somali and Somaliland shillings also show their flag on screen
// (see components/MoneySign.tsx).
export const CURRENCY_INFO: Record<string, { sign: string; decimals: number; name: string }> = {
  UGX: { sign: 'UGX', decimals: 0, name: 'Uganda shilling' },
  KES: { sign: 'KES', decimals: 0, name: 'Kenya shilling' },
  TZS: { sign: 'TZS', decimals: 0, name: 'Tanzania shilling' },
  RWF: { sign: 'RWF', decimals: 0, name: 'Rwanda franc' },
  ETB: { sign: 'ETB', decimals: 0, name: 'Ethiopian birr' },
  BDT: { sign: 'BDT', decimals: 0, name: 'Bangladesh taka' },
  USD: { sign: '$', decimals: 2, name: 'US dollar' },
  SOS: { sign: 'Sh.So', decimals: 0, name: 'Somali shilling' },
  SLSH: { sign: 'Sh.SL', decimals: 0, name: 'Somaliland shilling' },
};

// Currencies the shop can choose in More → Money and payments.
export const CURRENCIES = Object.keys(CURRENCY_INFO);

const info = (code: string) => CURRENCY_INFO[code] ?? { sign: code, decimals: 0, name: code };

// The shop's main currency. It starts as UGX and is changed by setCurrency()
// when the shop settings load (see App.tsx).
let currency = 'UGX';

export function setCurrency(code: string) {
  currency = code || 'UGX';
}

// The shop's currency code on its own, e.g. "UGX" or "USD".
export const currencyCode = () => currency;
// What goes before a number: "UGX", "$", "Sh.SL".
export const currencySign = (code = currency) => info(code).sign;
// How many cents the money has: 2 for the dollar, 0 for the rest.
export const decimalsOf = (code = currency) => info(code).decimals;
// 100 for the dollar (cents in a dollar), 1 for the rest.
const scaleOf = (code = currency) => 10 ** decimalsOf(code);

// The number alone, without the sign: 5500 → "5,500", 650 (USD) → "6.50".
export function moneyNumber(amount: number, code = currency): string {
  const d = decimalsOf(code);
  return (amount / 10 ** d).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}

// Turns 5500 into "UGX 5,500", 650 into "$6.50" (when the shop is in dollars).
export function formatMoney(amount: number, code = currency): string {
  const sign = amount < 0 ? '-' : '';
  const s = currencySign(code);
  const n = moneyNumber(Math.abs(amount), code);
  return s === '$' ? `${sign}$${n}` : `${sign}${s} ${n}`;
}

// Money for the small boxes: the full amount, so the boxes add up (13,500 once
// showed as "14k", beside 10k in cash and 3,500 on credit). Only from 100
// million is it shortened, to two decimals: UGX 135.24M.
export function formatShort(amount: number, code = currency): string {
  const n = Math.abs(amount) / scaleOf(code);
  if (n < 100_000_000) return formatMoney(amount, code);
  const s = currencySign(code);
  const text = `${(n / 1_000_000).toLocaleString('en-US', { maximumFractionDigits: 2 })}M`;
  return `${amount < 0 ? '-' : ''}${s === '$' ? '$' : `${s} `}${text}`;
}

// What the owner typed in a money box → the whole number we save.
// "6.50" in a dollar shop → 650. "5500" in a shilling shop → 5500.
export function toMinor(text: string, code = currency): number {
  // One comma with one or two digits after it is the dot of some phones: "6,50"
  // is 6.50. Any other comma is for thousands: "1,250".
  const dotted = decimalsOf(code) ? String(text).replace(/^(\d*),(\d{1,2})$/, '$1.$2') : String(text);
  const n = Number(dotted.replace(/,/g, ''));
  return Number.isFinite(n) ? Math.round(n * scaleOf(code)) : 0;
}

// What may be typed in a money box: digits, and one dot for money with cents.
// (A second dot, "2..50", made the whole amount count as 0. In shillings a dot
// can only be a thousands dot: "5.500" is 5500, not 6.)
export function typedMoney(text: string, code = currency): string {
  const latin = latinDigits(text);
  if (!decimalsOf(code)) return notTooBig(latin.replace(/\D/g, ''), code);
  // (A comma stays as typed: only the digits after it say what it is, see toMinor.)
  const [whole, ...rest] = latin.replace(/[^\d.,]/g, '').split('.');
  return notTooBig(rest.length ? `${whole}.${rest.join('')}` : whole, code);
}

// The online database takes no amount above 2,147 million. With a few zeros too
// many, the whole sale (or product) was refused there and lost.
export const MAX_MONEY = 2_000_000_000;
// Takes no more digits once the amount would be above that.
export function notTooBig(text: string, code = currency): string {
  let out = text;
  while (toMinor(out, code) > MAX_MONEY) out = out.slice(0, -1);
  return out;
}

// A saved amount → the text to put back in a money box: 650 → "6.50", 5500 → "5500".
export function fromMinor(amount: number | null | undefined, code = currency): string {
  if (amount == null) return '';
  const d = decimalsOf(code);
  return d ? (amount / 10 ** d).toFixed(d) : String(amount);
}

// The keyboard a money box should open: with a dot for dollars, digits only otherwise.
export const moneyInputMode = (code = currency): 'decimal' | 'numeric' => (decimalsOf(code) ? 'decimal' : 'numeric');

// ---- Other money taken at the counter ----
// Rates are written the way people say them: "$1 = 8,500 Sh.SL".
// So each money has a rate "how many of it for one US dollar" (the dollar is 1).

// Changes an amount from one money to another using today's rates.
// perDollar: { SLSH: 8500, SOS: 27000, UGX: 3700 } (the dollar itself is always 1).
export function convert(amount: number, from: string, to: string, perDollar: Record<string, number>): number {
  if (from === to) return amount;
  const rateFrom = from === 'USD' ? 1 : perDollar[from];
  const rateTo = to === 'USD' ? 1 : perDollar[to];
  if (!rateFrom || !rateTo) return 0;
  const dollars = amount / scaleOf(from) / rateFrom;
  return Math.round(dollars * rateTo * scaleOf(to));
}

import { lineTotal } from '../lib/units';

// Taking a sale back (all of it, or some items): how much goes where. Worked
// out before anything is saved, and tested on its own (returnMoney.test.ts).

export type ReturnMoneyInput = {
  value: number; // what the items brought back were sold for
  total: number; // the whole sale
  owed: number; // how much of it went on credit
  usedOwn: number; // how much was paid with money the client had left before
  balance: number; // what the client owes the shop now, all sales together
  // The same sale, taken back in part before.
  before: { value: number; offBook: number };
  keep: boolean; // the client leaves the money with the shop for next time
};

//   offBook:  taken off what the client still owes for this sale, first
//   giveBack: money handed to the customer now
//   kept:     put in the client's book, for next time
// Together they are always `value`.
export function returnMoney(r: ReturnMoneyInput) {
  // They may have paid this sale's credit since: then it is money to give back.
  const stillOwed = Math.min(Math.max(0, r.owed - r.before.offBook), Math.max(0, r.balance));
  const offBook = Math.min(r.value, stillOwed);
  // Money that came in for this sale. The client's own money, left before and
  // used up on it, goes back to where it was: in their book.
  const cameIn = Math.max(0, r.total - Math.max(0, r.usedOwn) - r.before.value - offBook);
  const back = Math.min(r.value - offBook, cameIn);
  const ownAgain = r.value - offBook - back;
  return { offBook, giveBack: r.keep ? 0 : back, kept: ownAgain + (r.keep ? back : 0), canKeep: back };
}

// A sale paid by mobile money and cash together: how the money given back is
// split so each part goes back the way it came. Cash first, because it is in
// the drawer; the rest by phone, never more than came that way.
//   cash / mobile: what came each way, less what was given back that way before
export function splitBack(giveBack: number, cash: number, mobile: number) {
  const byMobile = Math.min(Math.max(0, mobile), Math.max(0, giveBack - Math.max(0, cash)));
  return { mobile: byMobile, cash: giveBack - byMobile };
}

// The money for `qty` of a line of which `left` is not brought back yet. Each
// line was rounded to whole money when sold; worked out this way, bringing it
// back in parts adds up to exactly what was paid.
export const backTotal = (left: number, qty: number, price: number) => lineTotal(left, price) - lineTotal(Math.max(0, left - qty), price);

// The id of the row that takes a sale back: made from the sale's own id and
// how many times it was taken back before. Two phones with no internet that
// both cancel one sale make the same id, so only the first is kept online.
// (A normal id has a 4 where this one has an 8, so it is never another sale's.)
export function returnId(saleId: string, timesBefore: number) {
  const last = (parseInt(saleId.slice(-4), 16) + timesBefore) % 0x10000;
  return `${saleId.slice(0, 14)}8${saleId.slice(15, -4)}${last.toString(16).padStart(4, '0')}`;
}

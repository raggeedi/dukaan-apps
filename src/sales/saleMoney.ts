export type SaleMoneyInput = {
  total: number;
  customerId: string | null; // null = walk-in
  paidBy: string;
  // Cash handed over, or for phone money the part that really came (a client
  // paying only part by Zaad). null = paid the whole amount by phone.
  cashGiven: number | null;
  clientCredit: number;
  keepExtra: boolean;
};

// The money of a sale, worked out before anything is saved (kept apart so it
// can be tested on its own, see saleMoney.test.ts):
//   change:     handed back to the buyer
//   kept:       what really stays in the drawer
//   bookChange: + you demand it from the client, − the client demands it
export function saleMoney(sale: SaleMoneyInput) {
  const isClient = sale.customerId !== null;
  // What the buyer has to hand over now, after using any money we hold for them.
  const toPay = sale.total - sale.clientCredit;
  const given = sale.cashGiven !== null ? sale.cashGiven : toPay;
  const extra = Math.max(0, given - toPay);
  // Change: a walk-in always gets it; a client only if they don't keep it in the book.
  const change = sale.paidBy === 'cash' && extra > 0 && !(isClient && sale.keepExtra) ? extra : 0;
  const kept = given - change;
  // Walk-ins have no book.
  const bookChange = isClient ? sale.total - kept : 0;
  return { change, kept, bookChange };
}

// A client's own money (left with the shop on an earlier sale) used up on a
// sale is saved in the book as its own entry, marked with this word in
// `paid_by`. It is not new credit: the client owes nothing for it. Reports,
// receipts and the client's history leave it out of "Sold on credit" / "Owes".
export const USED_CREDIT = 'usedcredit';

// The book entries one sale makes: the client's money used up (marked), and
// what is new in the book: + they owe it, − they left extra with the shop.
// Together they add up to bookChange, so the balance is the same as before.
export function bookEntries(bookChange: number, clientCredit: number) {
  const used = Math.max(0, clientCredit);
  const entries: { amount: number; paidBy: string | null }[] = [];
  if (used > 0) entries.push({ amount: used, paidBy: USED_CREDIT });
  if (bookChange - used !== 0) entries.push({ amount: bookChange - used, paidBy: null });
  return entries;
}

// SQL: how much of sale `s` is new credit (the client owes it), leaving out
// the client's own money used up on it. Old sales have no marked entry, so
// for them it is book_change, as before.
export const owedSql = (s = 's') =>
  `(COALESCE(${s}.book_change, 0) - COALESCE((SELECT SUM(u.amount) FROM credit_entries u
     WHERE u.sale_id = ${s}.id AND u.paid_by = '${USED_CREDIT}'), 0))`;

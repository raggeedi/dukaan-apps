export type SaleMoneyInput = {
  total: number;
  customerId: string | null; // null = walk-in
  paidBy: string;
  // Cash handed over, or for phone money the part that really came (a client
  // paying only part by Zaad). null = paid the whole amount by phone.
  cashGiven: number | null;
  // The part that came by mobile money, when the rest is paid in cash.
  mobileAmount?: number;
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
  const given = sale.cashGiven !== null ? sale.cashGiven + (sale.mobileAmount ?? 0) : toPay;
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

// ---- Paid in cash and by mobile money together ----

type PaidWays = { paid_by: string; mobile_by?: string | null; mobile_amount?: number | null };
// The ways one sale was paid and how much came by each, mobile money first.
// `money`: all that came in (total - book_change).
export function paidParts(sale: PaidWays, money: number) {
  const mobile = sale.mobile_by ? (sale.mobile_amount ?? 0) : 0;
  if (!sale.mobile_by || mobile === 0) return [{ by: sale.paid_by, amount: money }];
  return [{ by: sale.mobile_by, amount: mobile }, { by: sale.paid_by, amount: money - mobile }];
}

// SQL: the money of the sales that match `where`, one row (paid_by, amount)
// for each way it came. The parameters of `where` are needed twice.
export const moneyInSql = (where: string) =>
  `SELECT paid_by, total - COALESCE(book_change, 0) - COALESCE(mobile_amount, 0) AS amount FROM sales WHERE ${where}
     UNION ALL SELECT mobile_by, mobile_amount FROM sales WHERE mobile_by IS NOT NULL AND ${where}`;

// ---- Sales taken back (cancelled, or items brought back; see saveReturn.ts) ----

// In `paid_by` of a book entry: money of a sale taken back that the client
// left with the shop for next time.
export const KEPT_MONEY = 'keptmoney';

// In `paid_by` of a book entry with no sale: a debt from before the shop used
// the app, copied from its paper book. It is owed, but no money moved and
// nothing was sold: the Report's money in and the cash box leave it out.
export const OLD_DEBT = 'olddebt';

// SQL: what sale `s` adds to "Sold on credit". A row that takes a sale back
// lowers it by what came off the client's book, not by money kept for them.
export const creditSql = (s = 's') =>
  `(CASE WHEN ${s}.returns_sale_id IS NULL THEN MAX(${owedSql(s)}, 0)
     ELSE COALESCE((SELECT SUM(k.amount) FROM credit_entries k WHERE k.sale_id = ${s}.id AND k.paid_by IS NULL), 0) END)`;

// SQL, 1 or 0: does row `s` count as a sale in a period ending at ? (one
// parameter). Not the rows that take a sale back, nor a sale wholly cancelled
// before that time. Cancelled later, it still counts on its own day: a day
// that was closed doesn't change.
export const countsSql = (s = 's') =>
  `(CASE WHEN ${s}.returns_sale_id IS NULL AND NOT EXISTS (SELECT 1 FROM sales r
     WHERE r.returns_sale_id = ${s}.id AND r.return_all = 1 AND datetime(r.created_at) < ?) THEN 1 ELSE 0 END)`;

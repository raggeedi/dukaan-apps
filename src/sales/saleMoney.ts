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

import type { Transaction } from '@powersync/web';
import { currentStaffId, db, shopId } from '../db/database';
import type { CartLine } from '../cart/useCart';
import type { PaymentMethod } from '../lib/payments';

export type SaleInput = {
  lines: CartLine[];
  total: number;
  customerId: string | null; // null = walk-in buyer
  paidBy: PaymentMethod;
  cashGiven: number | null; // only for cash
  // Money the shop already holds for this client (the client demands it).
  // It is used up first, so they pay less now. 0 for walk-ins.
  clientCredit: number;
  // Client paid too much in cash: true = keep the extra in the book
  // (the client demands it later), false = give it back as change.
  keepExtra: boolean;
  // Paid in other money than the shop's: which, how much of it, and the rate.
  paidCurrency?: string | null;
  paidAmount?: number | null;
  paidRate?: number | null;
  // Restaurant bills: dishes are not taken out of stock.
  noStock?: boolean;
  // More rows to save in the same transaction (a restaurant closes its order).
  alsoSave?: (tx: Transaction, saleId: string) => Promise<void>;
};

// Saves a finished sale. These rows are written together:
//   1. one `sales` row (the receipt),
//   2. one `sale_items` row per product in the cart,
//   3. one `stock_moves` row per product, taking it out of stock,
//   4. for a client, one `credit_entries` row if the book changes:
//        +  the client paid less: you demand the rest from them,
//        -  the client paid more and left it: they demand it from you.
// writeTransaction means all of them are saved, or none if something fails.
export async function saveSale(sale: SaleInput) {
  if (sale.lines.length === 0) throw new Error('A sale needs at least one product.');
  const isClient = sale.customerId !== null;
  // What the buyer has to hand over now, after using any money we hold for them.
  const toPay = sale.total - sale.clientCredit;
  const given = sale.paidBy === 'cash' && sale.cashGiven !== null ? sale.cashGiven : toPay;
  const extra = Math.max(0, given - toPay);

  // Change: a walk-in always gets it; a client only if they don't keep it in the book.
  const change = sale.paidBy === 'cash' && extra > 0 && !(isClient && sale.keepExtra) ? extra : 0;
  // Money that really stays in the drawer for this sale.
  const kept = given - change;
  // The change to the client's book (walk-ins have no book):
  // positive = you demand it from them, negative = they demand it from you.
  const bookChange = isClient ? sale.total - kept : 0;

  const saleId = await db.writeTransaction(async (tx) => {
    const { id: saleId } = await tx.get<{ id: string }>('SELECT uuid() AS id');

    await tx.execute(
      `INSERT INTO sales (id, shop_id, customer_id, total, paid_by, cash_given, change_given, book_change, staff_id,
         paid_currency, paid_amount, paid_rate, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
      [
        saleId, shopId(), sale.customerId, sale.total, sale.paidBy, sale.cashGiven, change, bookChange, currentStaffId(),
        sale.paidCurrency ?? null, sale.paidAmount ?? null, sale.paidRate ?? null,
      ],
    );

    if (bookChange !== 0) {
      await tx.execute(
        `INSERT INTO credit_entries (id, shop_id, customer_id, amount, sale_id, staff_id, created_at)
         VALUES (uuid(), ?, ?, ?, ?, ?, datetime('now'))`,
        [shopId(), sale.customerId, bookChange, saleId, currentStaffId()],
      );
    }

    for (const line of sale.lines) {
      await tx.execute(
        `INSERT INTO sale_items (id, shop_id, sale_id, product_id, qty, unit_price, unit_cost)
         VALUES (uuid(), ?, ?, ?, ?, ?, ?)`,
        [shopId(), saleId, line.product.id, line.qty, line.product.price ?? 0, line.product.cost_price],
      );
      if (sale.noStock) continue;
      await tx.execute(
        `INSERT INTO stock_moves (id, shop_id, product_id, qty_change, reason, staff_id, created_at)
         VALUES (uuid(), ?, ?, ?, 'sale', ?, datetime('now'))`,
        [shopId(), line.product.id, -line.qty, currentStaffId()],
      );
    }
    if (sale.alsoSave) await sale.alsoSave(tx, saleId);
    return saleId;
  });

  return { change, bookChange, saleId };
}

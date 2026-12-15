import { db, DEMO_SHOP_ID } from '../db/database';
import type { CartLine } from '../cart/useCart';
import type { PaymentMethod } from '../lib/payments';

export type SaleInput = {
  lines: CartLine[];
  total: number;
  customerId: string | null; // null = walk-in buyer
  paidBy: PaymentMethod;
  cashGiven: number | null; // only for cash
};

// Saves a finished sale. Three kinds of rows are written together:
//   1. one `sales` row (the receipt),
//   2. one `sale_items` row per product in the cart,
//   3. one `stock_moves` row per product, taking it out of stock,
//   4. if a client paid less than the total, one `credit_entries` row
//      adding the shortfall to their lend book.
// writeTransaction means all of them are saved, or none if something fails.
export async function saveSale(sale: SaleInput) {
  const isCash = sale.paidBy === 'cash' && sale.cashGiven !== null;
  // Change: only when more cash was given than the total.
  const change = isCash ? Math.max(0, sale.cashGiven! - sale.total) : null;
  // Shortfall: only a saved client may owe money; a walk-in must pay in full.
  const onCredit = isCash && sale.customerId ? Math.max(0, sale.total - sale.cashGiven!) : 0;

  await db.writeTransaction(async (tx) => {
    const { id: saleId } = await tx.get<{ id: string }>('SELECT uuid() AS id');

    await tx.execute(
      `INSERT INTO sales (id, shop_id, customer_id, total, paid_by, cash_given, change_given, on_credit, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
      [saleId, DEMO_SHOP_ID, sale.customerId, sale.total, sale.paidBy, sale.cashGiven, change, onCredit],
    );

    if (onCredit > 0) {
      await tx.execute(
        `INSERT INTO credit_entries (id, shop_id, customer_id, amount, sale_id, created_at)
         VALUES (uuid(), ?, ?, ?, ?, datetime('now'))`,
        [DEMO_SHOP_ID, sale.customerId, onCredit, saleId],
      );
    }

    for (const line of sale.lines) {
      await tx.execute(
        `INSERT INTO sale_items (id, shop_id, sale_id, product_id, qty, unit_price)
         VALUES (uuid(), ?, ?, ?, ?, ?)`,
        [DEMO_SHOP_ID, saleId, line.product.id, line.qty, line.product.price ?? 0],
      );
      await tx.execute(
        `INSERT INTO stock_moves (id, shop_id, product_id, qty_change, reason, created_at)
         VALUES (uuid(), ?, ?, ?, 'sale', datetime('now'))`,
        [DEMO_SHOP_ID, line.product.id, -line.qty],
      );
    }
  });

  return { change, onCredit };
}

import type { Transaction } from '@powersync/web';
import { currentStaffId, db, shopId } from '../db/database';
import type { CartLine } from '../cart/useCart';
import type { PaymentMethod } from '../lib/payments';
import { roundQty } from '../lib/units';
import { bookEntries, saleMoney } from './saleMoney';

export type SaleInput = {
  lines: CartLine[];
  total: number;
  customerId: string | null; // null = walk-in buyer
  paidBy: PaymentMethod;
  cashGiven: number | null; // cash handed over, or the part that came by phone (null = all of it)
  // Paid together with cash (paidBy is 'cash'): the part that came by mobile
  // money, in the shop's money. cashGiven is then only the cash.
  mobileBy?: PaymentMethod | null;
  mobileAmount?: number;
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
  // The sale's own id. Paying an order uses the order's id, so two phones
  // that both take the payment can't save it twice. Empty = a new random id.
  saleId?: string;
  // Checked first, in the same transaction: throws if this can't be sold now.
  before?: (tx: Transaction) => Promise<void>;
  // More rows to save in the same transaction (a restaurant closes its order).
  alsoSave?: (tx: Transaction, saleId: string) => Promise<void>;
};

// Saves a finished sale. These rows are written together:
//   1. one `sales` row (the receipt),
//   2. one `sale_items` row per product in the cart,
//   3. one `stock_moves` row per product, taking it out of stock,
//   4. for a client, `credit_entries` rows if the book changes:
//        +  the client's own money (left before) used up on this sale, marked,
//        +  the client paid less: you demand the rest from them,
//        -  the client paid more and left it: they demand it from you.
// writeTransaction means all of them are saved, or none if something fails.
export async function saveSale(sale: SaleInput) {
  if (sale.lines.length === 0) throw new Error('A sale needs at least one product.');
  const { change, bookChange } = saleMoney(sale);
  const mobile = sale.mobileBy && sale.mobileAmount ? sale.mobileAmount : null;

  const saleId = await db.writeTransaction(async (tx) => {
    if (sale.before) await sale.before(tx);
    const saleId = sale.saleId ?? (await tx.get<{ id: string }>('SELECT uuid() AS id')).id;

    await tx.execute(
      `INSERT INTO sales (id, shop_id, customer_id, total, paid_by, cash_given, change_given, book_change, staff_id,
         paid_currency, paid_amount, paid_rate, mobile_by, mobile_amount, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%d %H:%M:%f', 'now'))`,
      [
        saleId, shopId(), sale.customerId, sale.total, sale.paidBy, sale.cashGiven, change, bookChange, currentStaffId(),
        sale.paidCurrency ?? null, sale.paidAmount ?? null, sale.paidRate ?? null,
        mobile ? sale.mobileBy : null, mobile,
      ],
    );

    // The client's own money used up (if any) and what is new in the book.
    for (const entry of sale.customerId ? bookEntries(bookChange, sale.clientCredit) : []) {
      await tx.execute(
        `INSERT INTO credit_entries (id, shop_id, customer_id, amount, sale_id, paid_by, staff_id, created_at)
         VALUES (uuid(), ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%d %H:%M:%f', 'now'))`,
        [shopId(), sale.customerId, entry.amount, saleId, entry.paidBy, currentStaffId()],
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
         VALUES (uuid(), ?, ?, ?, 'sale', ?, strftime('%Y-%m-%d %H:%M:%f', 'now'))`,
        [shopId(), line.product.id, -roundQty(line.qty), currentStaffId()],
      );
    }
    if (sale.alsoSave) await sale.alsoSave(tx, saleId);
    return saleId;
  });

  return { change, bookChange, saleId };
}


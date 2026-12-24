import type { Transaction } from '@powersync/web';
import type { Product } from '../db/schema';
import { currentStaffId, db, shopId } from '../db/database';
import { roundQty } from '../lib/units';
import { KEPT_MONEY, owedSql, USED_CREDIT } from './saleMoney';
import { backTotal, returnId, returnMoney, splitBack } from './returnMoney';

// Why a sale is taken back. It also says where the items go:
//   mistake:  a wrong sale, back in stock
//   returned: the customer brought it back, still good, back in stock
//   broken:   not put back in stock; what the shop paid for it is lost
export type ReturnReason = 'mistake' | 'returned' | 'broken';

export type SaleLine = {
  id: string; // of the sale_items row
  product: Product;
  qty: number; // sold
  left: number; // sold, less what was brought back before
  unit_price: number;
  unit_cost: number | null;
};

export type SaleRow = {
  id: string;
  customer_id: string | null;
  customer_name: string | null;
  staff_id: string | null;
  staff_name: string | null;
  total: number;
  paid_by: string;
  paid_currency: string | null;
  paid_amount: number | null;
  paid_rate: number | null;
  cash_given: number | null;
  mobile_by: string | null;
  mobile_amount: number | null;
  book_change: number | null;
  change_given: number | null;
  created_at: string;
  cancel_asked_at: string | null;
  cancel_note: string | null;
  cancel_asked_by: string | null;
  cancel_answer: string | null;
};

export type SaleDetails = {
  sale: SaleRow;
  lines: SaleLine[];
  times: number; // how many times items of it were taken back
  before: { value: number; offBook: number; cash: number; mobile: number }; // cash, mobile: given back each way
  owed: number; // of the sale, on credit then
  usedOwn: number; // the client's own money used on it
  balance: number; // what the client owes now, all together
};

type Reader = Pick<Transaction, 'getAll' | 'getOptional' | 'get'>;

// One sale with everything needed to show it or take it back.
export async function loadSale(saleId: string, from: Reader = db): Promise<SaleDetails | null> {
  const sale = await from.getOptional<SaleRow & { owed: number; used: number }>(
    `SELECT s.*, c.name AS customer_name, st.name AS staff_name, MAX(${owedSql()}, 0) AS owed,
            COALESCE((SELECT SUM(e.amount) FROM credit_entries e WHERE e.sale_id = s.id AND e.paid_by = '${USED_CREDIT}'), 0) AS used
     FROM sales s LEFT JOIN customers c ON c.id = s.customer_id LEFT JOIN staff st ON st.id = s.staff_id
     WHERE s.id = ? AND s.returns_sale_id IS NULL`,
    [saleId],
  );
  if (!sale) return null;
  const items = await from.getAll<{ id: string; product_id: string; qty: number; unit_price: number; unit_cost: number | null }>(
    'SELECT id, product_id, qty, unit_price, unit_cost FROM sale_items WHERE sale_id = ?',
    [saleId],
  );
  const products = await from.getAll<Product>('SELECT * FROM products WHERE id IN (SELECT product_id FROM sale_items WHERE sale_id = ?)', [saleId]);
  const back = await from.getAll<{ product_id: string; qty: number }>(
    `SELECT i.product_id, -SUM(i.qty) AS qty FROM sale_items i JOIN sales r ON r.id = i.sale_id
     WHERE r.returns_sale_id = ? GROUP BY i.product_id`,
    [saleId],
  );
  const earlier = await from.get<{ times: number; value: number; off_book: number; money: number; mobile: number }>(
    `SELECT COUNT(*) AS times, COALESCE(-SUM(r.total), 0) AS value,
            COALESCE(-SUM(r.total - COALESCE(r.book_change, 0)), 0) AS money,
            COALESCE(-SUM(CASE WHEN r.mobile_by IS NOT NULL THEN r.mobile_amount WHEN r.paid_by <> 'cash' THEN r.total - COALESCE(r.book_change, 0) ELSE 0 END), 0) AS mobile,
            COALESCE(-(SELECT SUM(e.amount) FROM credit_entries e JOIN sales x ON x.id = e.sale_id
                       WHERE x.returns_sale_id = ?1 AND e.paid_by IS NULL), 0) AS off_book
     FROM sales r WHERE r.returns_sale_id = ?1`,
    [saleId],
  );
  const balance = sale.customer_id
    ? (await from.get<{ balance: number }>('SELECT COALESCE(SUM(amount), 0) AS balance FROM credit_entries WHERE customer_id = ?', [sale.customer_id])).balance
    : 0;
  const gone = new Map(back.map((b) => [b.product_id, b.qty]));
  const lines: SaleLine[] = items.flatMap((i) => {
    const product = products.find((p) => p.id === i.product_id);
    if (!product) return [];
    const taken = Math.min(i.qty, gone.get(i.product_id) ?? 0);
    gone.set(i.product_id, (gone.get(i.product_id) ?? 0) - taken);
    const left = Math.round((i.qty - taken) * 1e8) / 1e8;
    return [{ id: i.id, product, qty: i.qty, left, unit_price: i.unit_price, unit_cost: i.unit_cost }];
  });
  return {
    sale,
    lines: lines.sort((a, b) => (a.product.name ?? '').localeCompare(b.product.name ?? '')),
    times: earlier.times,
    before: { value: earlier.value, offBook: earlier.off_book, cash: earlier.money - earlier.mobile, mobile: earlier.mobile },
    owed: sale.owed,
    usedOwn: sale.used,
    balance,
  };
}

// What taking back `picked` (line id → how many) comes to.
export function planReturn(d: SaleDetails, picked: Record<string, number>, keep: boolean) {
  const lines = d.lines
    .map((line) => ({ line, qty: Math.min(line.left, Math.max(0, picked[line.id] ?? 0)) }))
    .filter((l) => l.qty > 0);
  const all = d.lines.every((line) => (picked[line.id] ?? 0) >= line.left);
  const value = all
    ? d.sale.total - d.before.value // exactly what is left of the sale
    : lines.reduce((sum, { line, qty }) => sum + backTotal(line.left, qty, line.unit_price), 0);
  const money = returnMoney({ value, total: d.sale.total, owed: d.owed, usedOwn: d.usedOwn, balance: d.balance, before: d.before, keep });
  // Paid by mobile money and cash together: how much goes back each way.
  const mobile = d.sale.mobile_amount ?? 0;
  const cashIn = d.sale.total - (d.sale.book_change ?? 0) - mobile;
  const ways = d.sale.mobile_by ? splitBack(money.giveBack, cashIn - d.before.cash, mobile - d.before.mobile) : { mobile: 0, cash: money.giveBack };
  return { lines, all, value, ...money, ways };
}

export type ReturnInput = {
  saleId: string;
  picked: Record<string, number>;
  reason: ReturnReason;
  keep: boolean;
  paidBy: string; // how the money is given back
  // Paid by mobile money and cash together: each part goes back the way it
  // came (paidBy is then not used).
  asPaid?: boolean;
  // Given back in the other money the sale was paid in: how much of it (with
  // asPaid: for the cash part).
  otherAmount?: number | null;
  // What the screen showed. When it is not so any more (another phone took
  // some back, the client paid), nothing is saved and the owner looks again.
  expected: { giveBack: number; offBook: number; kept: number; ways: { mobile: number } };
};

export class SaleChangedError extends Error {}

// Takes a sale back, all of it or some items. Written together, or not at all:
//   1. one `sales` row below zero, pointing at the sale,
//   2. one `sale_items` row below zero per product,
//   3. one `stock_moves` row per product back in stock (not when broken),
//   4. for a client, what comes off the book, and what is kept in it,
//   5. the answer to a cashier who asked for it.
export async function saveReturn(input: ReturnInput) {
  return db.writeTransaction(async (tx) => {
    const d = await loadSale(input.saleId, tx);
    if (!d) throw new SaleChangedError('The sale is gone.');
    const plan = planReturn(d, input.picked, input.keep);
    const { expected } = input;
    const asShown = plan.giveBack === expected.giveBack && plan.offBook === expected.offBook && plan.kept === expected.kept && plan.ways.mobile === expected.ways.mobile;
    const stillThere = d.lines.every((line) => (input.picked[line.id] ?? 0) <= line.left + 1e-6);
    if (plan.lines.length === 0 || !asShown || !stillThere) throw new SaleChangedError('The sale has changed.');

    const { sale } = d;
    const id = returnId(sale.id, d.times);
    const now = "strftime('%Y-%m-%d %H:%M:%f', 'now')";
    // Both ways: the mobile part has its own columns. Only one of them: a row as any other.
    const byMobile = input.asPaid && sale.mobile_by ? plan.ways.mobile : 0;
    const both = byMobile > 0 && byMobile < plan.giveBack;
    const paidBy = plan.giveBack <= 0 ? sale.paid_by : !input.asPaid ? input.paidBy : byMobile > 0 && !both ? sale.mobile_by : 'cash';
    const other = plan.giveBack > byMobile && input.otherAmount ? input.otherAmount : null;
    await tx.execute(
      `INSERT INTO sales (id, shop_id, customer_id, total, paid_by, book_change, staff_id, returns_sale_id, return_reason,
         return_all, returned_by, paid_currency, paid_amount, paid_rate, mobile_by, mobile_amount, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${now})`,
      [
        id, shopId(), sale.customer_id, -plan.value, paidBy, -(plan.offBook + plan.kept),
        sale.staff_id, sale.id, input.reason, plan.all ? 1 : 0, currentStaffId(),
        other ? sale.paid_currency : null, other ? -other : null, other ? sale.paid_rate : null,
        both ? sale.mobile_by : null, both ? -byMobile : null,
      ],
    );
    for (const [amount, paidBy] of [[plan.offBook, null], [plan.kept, KEPT_MONEY]] as const) {
      if (!sale.customer_id || amount <= 0) continue;
      await tx.execute(
        `INSERT INTO credit_entries (id, shop_id, customer_id, amount, sale_id, paid_by, staff_id, created_at)
         VALUES (uuid(), ?, ?, ?, ?, ?, ?, ${now})`,
        [shopId(), sale.customer_id, -amount, id, paidBy, currentStaffId()],
      );
    }
    for (const { line, qty } of plan.lines) {
      // Broken: the money goes back but the item is lost, so its buying price
      // is not taken off the costs again. (Unknown stays unknown.)
      const cost = input.reason === 'broken' && line.unit_cost !== null ? 0 : line.unit_cost;
      await tx.execute(
        `INSERT INTO sale_items (id, shop_id, sale_id, product_id, qty, unit_price, unit_cost) VALUES (uuid(), ?, ?, ?, ?, ?, ?)`,
        [shopId(), id, line.product.id, -qty, line.unit_price, cost],
      );
      if (input.reason === 'broken') continue;
      await tx.execute(
        `INSERT INTO stock_moves (id, shop_id, product_id, qty_change, reason, staff_id, created_at)
         VALUES (uuid(), ?, ?, ?, 'sale', ?, ${now})`,
        [shopId(), line.product.id, roundQty(qty), currentStaffId()],
      );
    }
    if (sale.cancel_asked_at && !sale.cancel_answer) await tx.execute("UPDATE sales SET cancel_answer = 'yes' WHERE id = ?", [sale.id]);
    return { id, ...plan };
  });
}

// A cashier asks the owner to cancel a sale. Nothing else changes.
export async function askToCancel(saleId: string, note: string) {
  await db.execute(
    `UPDATE sales SET cancel_asked_at = strftime('%Y-%m-%d %H:%M:%f', 'now'), cancel_note = ?, cancel_asked_by = ?, cancel_answer = NULL WHERE id = ?`,
    [note.trim().slice(0, 300) || null, currentStaffId(), saleId],
  );
}

// The owner says no: the sale stays.
export async function refuseToCancel(saleId: string) {
  await db.execute("UPDATE sales SET cancel_answer = 'no' WHERE id = ?", [saleId]);
}

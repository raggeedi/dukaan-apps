import type { Transaction } from '@powersync/web';
import { currentStaffId, db, shopId } from '../db/database';
import type { CartLine } from '../cart/useCart';
import type { Product } from '../db/schema';
import { lineTotal, roundQty } from '../lib/units';
import { t } from '../i18n/i18n';

// Pay later: a restaurant customer often pays only when the food has come.
// The waiter saves the order with who it is for ("4" for table 4, or "blue
// shirt"), can change it until it is paid, and pays it from the Waiting to
// pay list. Paying saves a normal sale, so the Report and the credit book
// work as before.
//
// A dish is never deleted from an order: taking it off keeps the row with
// who took it off and why, so the owner sees every change on the Report.
// (Undo, right after a mistake, puts it back.)

// Why a dish was taken off. 'cooked' is food lost: the owner sees its cost.
export type RemoveReason = 'changed' | 'left' | 'mistake' | 'cooked';
export const REMOVE_REASONS: RemoveReason[] = ['changed', 'left', 'mistake', 'cooked'];

// A line of an order as the screens read it (with its dish).
export type OrderLine = {
  id: string;
  order_id: string;
  product_id: string;
  qty: number;
  unit_price: number;
  removed_at: string | null;
  removed_reason: RemoveReason | null;
  created_at: string;
  name: string;
  emoji: string | null;
  photo: string | null;
  unit: string | null;
};

// "Table 4", "blue shirt", or "#12" when nothing was written.
export function orderName(o: { label: string | null; number: number | null }) {
  const label = o.label?.trim();
  if (label && /^\d+$/.test(label)) return t('Table {n}', { n: label });
  return label || `#${o.number ?? ''}`;
}

// Saves the cart as a new open order. Returns its id.
export async function saveOrder(lines: CartLine[], label: string) {
  if (lines.length === 0) throw new Error('An order needs at least one dish.');
  return db.writeTransaction(async (tx) => {
    const { id } = await tx.get<{ id: string }>('SELECT uuid() AS id');
    // "#14": counted per day on this phone.
    const { n } = await tx.get<{ n: number }>(
      "SELECT COUNT(*) AS n FROM orders WHERE date(created_at, 'localtime') = date('now', 'localtime')",
    );
    await tx.execute(
      `INSERT INTO orders (id, shop_id, number, kind, label, status, staff_id, delivery_fee, created_at)
       VALUES (?, ?, ?, 'table', ?, 'open', ?, 0, datetime('now'))`,
      [id, shopId(), n + 1, label.trim() || null, currentStaffId()],
    );
    await addLines(tx, id, lines);
    return id;
  });
}

// "Add more dishes": the cart goes into an open order. A dish already on it
// (at the same price, written by the same waiter) gets more; anything else is
// a new line. Two waiters each get their own line: adding to one line on two
// phones with no internet kept only one of the two changes.
export async function addToOrder(orderId: string, lines: CartLine[]) {
  await db.writeTransaction(async (tx) => {
    await mustBeOpen(tx, orderId);
    await addLines(tx, orderId, lines);
  });
}

async function addLines(tx: Transaction, orderId: string, lines: CartLine[]) {
  for (const line of lines) {
    const price = line.product.price ?? 0;
    const same = await tx.getOptional<{ id: string; qty: number }>(
      'SELECT id, qty FROM order_items WHERE order_id = ? AND product_id = ? AND unit_price = ? AND staff_id IS ? AND removed_at IS NULL',
      [orderId, line.product.id, price, currentStaffId()],
    );
    if (same) {
      await tx.execute('UPDATE order_items SET qty = ? WHERE id = ?', [roundQty(same.qty + line.qty), same.id]);
    } else {
      await tx.execute(
        `INSERT INTO order_items (id, shop_id, order_id, product_id, qty, unit_price, staff_id, created_at)
         VALUES (uuid(), ?, ?, ?, ?, ?, ?, datetime('now'))`,
        [shopId(), orderId, line.product.id, roundQty(line.qty), price, currentStaffId()],
      );
    }
  }
}

// + on a line of the order.
// (The amount is read again inside the write, here and below: the screen may
// be a moment behind a quick second tap or another waiter's change.)
export async function addMore(item: { id: string; order_id: string }, qty: number) {
  await db.writeTransaction(async (tx) => {
    await mustBeOpen(tx, item.order_id);
    const now = await itemNow(tx, item.id);
    if (!now || now.removed_at) return;
    await tx.execute('UPDATE order_items SET qty = ? WHERE id = ?', [roundQty(now.qty + qty), item.id]);
  });
}

// Takes `qty` of a line off the order, with the reason. All of it: the line
// is crossed out. Part of it: the line keeps the rest, and a new crossed-out
// line holds what was taken off.
export async function removeFromOrder(item: OrderLine, qty: number, reason: RemoveReason) {
  await db.writeTransaction(async (tx) => {
    await mustBeOpen(tx, item.order_id);
    const now = await itemNow(tx, item.id);
    if (!now || now.removed_at) return; // already taken off
    const take = roundQty(Math.min(qty, now.qty));
    if (take <= 0) return;
    if (take >= now.qty) {
      await tx.execute(
        "UPDATE order_items SET removed_at = datetime('now'), removed_reason = ?, removed_by = ? WHERE id = ? AND removed_at IS NULL",
        [reason, currentStaffId(), item.id],
      );
      return;
    }
    await tx.execute('UPDATE order_items SET qty = ? WHERE id = ?', [roundQty(now.qty - take), item.id]);
    await tx.execute(
      `INSERT INTO order_items (id, shop_id, order_id, product_id, qty, unit_price, staff_id, created_at,
         removed_at, removed_reason, removed_by)
       VALUES (uuid(), ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, ?)`,
      [shopId(), item.order_id, item.product_id, take, item.unit_price, currentStaffId(), item.created_at, reason, currentStaffId()],
    );
  });
}

// Undo on a crossed-out line: it goes back on the order (into the same dish's
// line if there is one).
export async function undoRemove(item: OrderLine) {
  await db.writeTransaction(async (tx) => {
    await mustBeOpen(tx, item.order_id);
    const now = await itemNow(tx, item.id);
    if (!now?.removed_at) return; // a second tap on Undo: it is already back
    const same = await tx.getOptional<{ id: string; qty: number }>(
      'SELECT id, qty FROM order_items WHERE order_id = ? AND product_id = ? AND unit_price = ? AND removed_at IS NULL',
      [item.order_id, item.product_id, item.unit_price],
    );
    if (same) {
      await tx.execute('UPDATE order_items SET qty = ? WHERE id = ?', [roundQty(same.qty + now.qty), same.id]);
      await tx.execute('DELETE FROM order_items WHERE id = ?', [item.id]);
    } else {
      await tx.execute('UPDATE order_items SET removed_at = NULL, removed_reason = NULL, removed_by = NULL WHERE id = ?', [item.id]);
    }
  });
}

// The customer left: nothing is charged. Every dish still on the order is
// crossed out: 'cooked' if the food was already made (food lost), else 'left'.
export async function cancelOrder(orderId: string, foodMade: boolean, note: string) {
  await db.writeTransaction(async (tx) => {
    await mustBeOpen(tx, orderId);
    await tx.execute(
      "UPDATE order_items SET removed_at = datetime('now'), removed_reason = ?, removed_by = ? WHERE order_id = ? AND removed_at IS NULL",
      [foodMade ? 'cooked' : 'left', currentStaffId(), orderId],
    );
    await tx.execute(
      "UPDATE orders SET status = 'cancelled', cancel_note = ?, closed_at = datetime('now') WHERE id = ?",
      [note.trim() || null, orderId],
    );
  });
}

// The order's dishes as cart lines, to save as a sale. Each line keeps the
// price it was ordered at.
export async function orderCartLines(orderId: string): Promise<CartLine[]> {
  const rows = await db.getAll<Product & { item_qty: number; item_price: number }>(
    `SELECT p.*, i.qty AS item_qty, i.unit_price AS item_price
     FROM order_items i JOIN products p ON p.id = i.product_id
     WHERE i.order_id = ? AND i.removed_at IS NULL
     ORDER BY datetime(i.created_at)`,
    [orderId],
  );
  return rows.map(({ item_qty, item_price, ...product }) => ({ product: { ...product, price: item_price }, qty: item_qty }));
}

// What paying an order adds to the sale (see saveSale), all in one transaction.
// `total` is what the checkout showed. If another waiter's change arrived
// while the checkout was open (a dish added or taken off on their phone),
// the bill is not saved: the waiter sees the order again and pays the new total.
//
// The sale gets the order's own id. Two waiters with no internet can both take
// the payment for one table; online the second one then finds the sale already
// there (see SupabaseConnector), so the money is never counted twice.
export const orderPayment = (orderId: string, total: number) => ({
  saleId: orderId,
  before: async (tx: Transaction) => {
    await mustBeOpen(tx, orderId);
    const live = await tx.getAll<{ qty: number; unit_price: number }>(
      'SELECT qty, unit_price FROM order_items WHERE order_id = ? AND removed_at IS NULL',
      [orderId],
    );
    if (live.reduce((sum, i) => sum + lineTotal(i.qty, i.unit_price), 0) !== total) throw new OrderChangedError();
  },
  alsoSave: async (tx: Transaction, saleId: string) => {
    await tx.execute("UPDATE orders SET status = 'paid', sale_id = ?, closed_at = datetime('now') WHERE id = ?", [saleId, orderId]);
  },
});

// A line of an order as it is in the database right now.
const itemNow = (tx: Transaction, id: string) =>
  tx.getOptional<{ qty: number; removed_at: string | null }>('SELECT qty, removed_at FROM order_items WHERE id = ?', [id]);

// Another waiter may have paid or cancelled it a moment ago (on this phone,
// or synced from theirs). Their payment goes online just before the order is
// closed there, so a sale with the order's id means it is paid too.
async function mustBeOpen(tx: Transaction, orderId: string) {
  const row = await tx.getOptional<{ status: string }>('SELECT status FROM orders WHERE id = ?', [orderId]);
  const paid = await tx.getOptional('SELECT id FROM sales WHERE id = ?', [orderId]);
  if (row?.status !== 'open' || paid) throw new OrderClosedError();
}

export class OrderClosedError extends Error {
  constructor() {
    super('This order is already paid or cancelled.');
  }
}

export class OrderChangedError extends Error {
  constructor() {
    super('This order was changed on another phone.');
  }
}

// A saved time ("2026-12-19 14:02:11" on the phone, or with ".123Z" from
// online; both UTC) as milliseconds.
export const timeMs = (sqliteTime: string) => new Date(sqliteTime.replace(' ', 'T').replace(/Z$/, '') + 'Z').getTime();

// Minutes since a saved time.
export function minutesSince(sqliteTime: string, now = Date.now()) {
  return Math.max(0, Math.floor((now - timeMs(sqliteTime)) / 60000));
}

// Over this many minutes, an order waiting to pay turns amber.
export const LATE_MINUTES = 45;

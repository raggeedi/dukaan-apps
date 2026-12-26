import type { Transaction } from '@powersync/web';
import { currentStaffId, db, shopId } from '../db/database';
import type { CartLine } from '../cart/useCart';
import type { Product } from '../db/schema';
import { exactQty, lineTotal } from '../lib/units';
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
//
// Adding is always a new row, never a bigger number on an old one: two
// waiters with no internet can both add tea to one table, and both teas stay.
// The screens, the bill and the sale show those rows as one line (sameDish).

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

// One line on the screen: every row of the same dish at the same price (and,
// for dishes taken off, taken off together). `ids` are its rows.
export type DishLine<T> = T & { ids: string[] };
type DishRow = { id: string; order_id?: string; product_id: string; qty: number; unit_price: number; removed_at?: string | null; removed_reason?: string | null };
export function sameDish<T extends DishRow>(rows: T[]): DishLine<T>[] {
  const lines = new Map<string, DishLine<T>>();
  for (const row of rows) {
    const key = [row.order_id, row.product_id, row.unit_price, row.removed_at, row.removed_reason].join('|');
    const line = lines.get(key);
    if (line) {
      line.qty = exactQty(line.qty + row.qty);
      line.ids.push(row.id);
    } else lines.set(key, { ...row, ids: [row.id] });
  }
  return [...lines.values()];
}

// What the dishes still on an order come to, line by line like the bill.
export const orderTotal = (rows: DishRow[]) =>
  sameDish(rows.filter((r) => !r.removed_at)).reduce((sum, l) => sum + lineTotal(l.qty, l.unit_price), 0);

// A label of 1 to 3 digits is a table. (More digits is a phone number.)
export const isTable = (label: string | null) => /^\d{1,3}$/.test(label?.trim() ?? '');

// What was typed as a label: "Table 4", "miis 4" and "04" are all table "4",
// so one table can't get two orders. Other words stay as typed.
export function tableLabel(text: string) {
  const words = text.trim();
  const table = /^(?:table|miiska|miis)?\s*(\d{1,3})$/i.exec(words);
  return table ? String(Number(table[1])) : words;
}

// "Table 4", "blue shirt", or "#12" when nothing was written.
export function orderName(o: { label: string | null; number: number | null }) {
  const label = o.label?.trim();
  if (label && isTable(label)) return t('Table {n}', { n: label });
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

// "Add more dishes": the cart goes into an open order.
export async function addToOrder(orderId: string, lines: CartLine[]) {
  await db.writeTransaction(async (tx) => {
    await mustBeOpen(tx, orderId);
    await addLines(tx, orderId, lines);
  });
}

async function addLines(tx: Transaction, orderId: string, lines: CartLine[]) {
  for (const line of lines) await addRow(tx, orderId, line.product.id, line.qty, line.product.price ?? 0);
}

const addRow = (tx: Transaction, orderId: string, productId: string, qty: number, price: number) =>
  tx.execute(
    `INSERT INTO order_items (id, shop_id, order_id, product_id, qty, unit_price, staff_id, created_at)
     VALUES (uuid(), ?, ?, ?, ?, ?, ?, datetime('now'))`,
    [shopId(), orderId, productId, exactQty(qty), price, currentStaffId()],
  );

// The dish of a line on the screen, and its rows as they are right now, the
// newest first. (Read again inside each write: the screen may be a moment
// behind a quick second tap or another waiter's change.)
type Dish = Pick<OrderLine, 'order_id' | 'product_id' | 'unit_price'>;
const rowsNow = (tx: Transaction, d: Dish) =>
  tx.getAll<{ id: string; qty: number; staff_id: string | null; created_at: string }>(
    `SELECT id, qty, staff_id, created_at FROM order_items
     WHERE order_id = ? AND product_id = ? AND unit_price = ? AND removed_at IS NULL ORDER BY julianday(created_at) DESC, id`,
    [d.order_id, d.product_id, d.unit_price],
  );

// + on a line of the order.
export async function addMore(dish: Dish, qty: number) {
  await db.writeTransaction(async (tx) => {
    await mustBeOpen(tx, dish.order_id);
    if ((await rowsNow(tx, dish)).length === 0) return; // just taken off
    await addRow(tx, dish.order_id, dish.product_id, qty, dish.unit_price);
  });
}

// Takes `qty` of a line off the order, with the reason: whole rows are
// crossed out. When only part of a row goes, it keeps the rest, and a new
// crossed-out row holds what was taken off.
export async function removeFromOrder(dish: Dish, qty: number, reason: RemoveReason) {
  await db.writeTransaction(async (tx) => {
    await mustBeOpen(tx, dish.order_id);
    // One time for all of it, so it shows as one crossed-out line.
    const { at } = await tx.get<{ at: string }>("SELECT datetime('now') AS at");
    let left = exactQty(qty);
    for (const row of await rowsNow(tx, dish)) {
      if (left <= 0) return;
      if (left >= row.qty) {
        await tx.execute('UPDATE order_items SET removed_at = ?, removed_reason = ?, removed_by = ? WHERE id = ?', [
          at, reason, currentStaffId(), row.id,
        ]);
        left = exactQty(left - row.qty);
        continue;
      }
      await tx.execute('UPDATE order_items SET qty = ? WHERE id = ?', [exactQty(row.qty - left), row.id]);
      await tx.execute(
        `INSERT INTO order_items (id, shop_id, order_id, product_id, qty, unit_price, staff_id, created_at,
           removed_at, removed_reason, removed_by)
         VALUES (uuid(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [shopId(), dish.order_id, dish.product_id, left, dish.unit_price, row.staff_id, row.created_at, at, reason, currentStaffId()],
      );
      return;
    }
  });
}

// Undo on a crossed-out line: its rows go back on the order.
export async function undoRemove(line: { order_id: string; ids: string[] }) {
  await db.writeTransaction(async (tx) => {
    await mustBeOpen(tx, line.order_id);
    for (const id of line.ids) {
      await tx.execute(
        'UPDATE order_items SET removed_at = NULL, removed_reason = NULL, removed_by = NULL WHERE id = ? AND removed_at IS NOT NULL',
        [id],
      );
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
  const rows = await db.getAll<Product & { id: string; product_id: string; qty: number; unit_price: number }>(
    `SELECT p.*, i.product_id, i.id, i.qty, i.unit_price
     FROM order_items i JOIN products p ON p.id = i.product_id
     WHERE i.order_id = ? AND i.removed_at IS NULL
     ORDER BY julianday(i.created_at)`,
    [orderId],
  );
  return sameDish(rows).map(({ ids: _ids, product_id, qty, unit_price, ...product }) => ({
    product: { ...product, id: product_id, price: unit_price },
    qty,
  }));
}

const dishKey = (productId: string, price: number, qty: number) => `${productId}/${price}/${exactQty(qty)}`;

// What paying an order adds to the sale (see saveSale), all in one transaction.
// `lines` are the dishes the checkout showed. If another waiter's change
// arrived while the checkout was open (a dish added, taken off, or changed for
// another at the same price), the bill is not saved: the waiter sees the order
// again and pays that.
//
// The sale gets the order's own id. Two waiters with no internet can both take
// the payment for one table; online the second one then finds the sale already
// there (see SupabaseConnector), so the money is never counted twice.
export const orderPayment = (orderId: string, lines: CartLine[]) => ({
  saleId: orderId,
  before: async (tx: Transaction) => {
    await mustBeOpen(tx, orderId);
    const rows = await tx.getAll<DishRow>('SELECT id, product_id, qty, unit_price, removed_at FROM order_items WHERE order_id = ?', [orderId]);
    const now = sameDish(rows.filter((r) => !r.removed_at)).map((r) => dishKey(r.product_id, r.unit_price, r.qty));
    const shown = lines.map((l) => dishKey(l.product.id, l.product.price ?? 0, l.qty));
    if (now.sort().join() !== shown.sort().join()) throw new OrderChangedError();
  },
  alsoSave: async (tx: Transaction, saleId: string) => {
    await tx.execute("UPDATE orders SET status = 'paid', sale_id = ?, closed_at = datetime('now') WHERE id = ?", [saleId, orderId]);
  },
});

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

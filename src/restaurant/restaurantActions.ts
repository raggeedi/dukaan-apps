import { currentStaffId, db, demoWasCleared, shopId } from '../db/database';
import type { CheckoutChoice } from '../components/CheckoutSheet';
import { saveSale } from '../sales/saveSale';
import type { Product } from '../db/schema';
import { periodStart } from '../lib/dates';

// Everything Restaurant mode writes: the business type, tables, orders and
// their dishes, the kitchen's Ready, paying a bill, the menu and expenses.
// Like the rest of the app, it all goes to the phone's own database first,
// so it works offline and syncs later.

export type BusinessType = 'shop' | 'restaurant';
export type OrderKind = 'table' | 'takeaway' | 'delivery';

// Today's date on the phone, as 'YYYY-MM-DD' (for "sold out today").
export function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------- Business type ----------

// Switches this phone's business between shop and restaurant. A restaurant
// with no tables gets 8, and the demo gets a few sample dishes.
export async function setBusinessType(type: BusinessType, tableShopId = shopId()) {
  await db.writeTransaction(async (tx) => {
    await tx.execute('UPDATE shops SET business_type = ?', [type]);
    if (type !== 'restaurant') return;

    const tables = await tx.get<{ n: number }>('SELECT count(*) AS n FROM restaurant_tables');
    if (tables.n === 0) {
      for (let i = 1; i <= 8; i++) {
        await tx.execute(
          `INSERT INTO restaurant_tables (id, shop_id, name, sort, created_at) VALUES (uuid(), ?, ?, ?, datetime('now'))`,
          [tableShopId, String(i), i],
        );
      }
    }

    // Sample dishes, only on a phone that still has the demo.
    if (!demoWasCleared()) {
      const dishes = await tx.get<{ n: number }>("SELECT count(*) AS n FROM products WHERE category IN ('Rice & meat', 'Breakfast')");
      if (dishes.n > 0) return;
      const demo: [string, number, number, string, string][] = [
        // name, price, cost, category, emoji
        ['Bariis iyo hilib ari', 15000, 6000, 'Rice & meat', '🍛'],
        ['Bariis iyo hilib geel', 17000, 7500, 'Rice & meat', '🍖'],
        ['Baasto', 10000, 3500, 'Rice & meat', '🍝'],
        ['Suqaar', 12000, 5000, 'Rice & meat', '🥩'],
        ['Kalluun iyo bariis', 16000, 7000, 'Rice & meat', '🐟'],
        ['Canjeero iyo beer', 8000, 3000, 'Breakfast', '🫓'],
        ['Sambuus', 1000, 400, 'Breakfast', '🥟'],
        ['Shaah caano', 1000, 300, 'Drinks', '☕'],
        ['Cabitaan cambe', 3000, 1200, 'Drinks', '🥤'],
      ];
      for (const [name, price, cost, category, emoji] of demo) {
        await tx.execute(
          `INSERT INTO products (id, shop_id, name, unit, price, cost_price, category, emoji, low_stock_at, created_at)
           VALUES (uuid(), ?, ?, 'piece', ?, ?, ?, ?, 0, datetime('now'))`,
          [tableShopId, name, price, cost, category, emoji],
        );
      }
    }
  });
}

// ---------- Tables ----------

export async function addTable(name: string) {
  const last = await db.get<{ sort: number }>('SELECT COALESCE(MAX(sort), 0) AS sort FROM restaurant_tables');
  await db.execute(
    `INSERT INTO restaurant_tables (id, shop_id, name, sort, created_at) VALUES (uuid(), ?, ?, ?, datetime('now'))`,
    [shopId(), name, last.sort + 1],
  );
}

export async function renameTable(id: string, name: string) {
  await db.execute('UPDATE restaurant_tables SET name = ? WHERE id = ?', [name, id]);
}

// A table with an open order can't be removed (its bill would be lost).
export async function removeTable(id: string): Promise<boolean> {
  const open = await db.getOptional("SELECT id FROM orders WHERE table_id = ? AND status = 'open'", [id]);
  if (open) return false;
  await db.execute('DELETE FROM restaurant_tables WHERE id = ?', [id]);
  return true;
}

// ---------- Orders ----------

export type NewOrder = {
  kind: OrderKind;
  tableId?: string | null;
  customerId?: string | null;
  customerName?: string;
  phone?: string;
  address?: string;
  rider?: string;
  deliveryFee?: number;
};

// Starts an order. Its number counts the orders made today: #1, #2, …
export async function createOrder(o: NewOrder): Promise<string> {
  return db.writeTransaction(async (tx) => {
    const { id } = await tx.get<{ id: string }>('SELECT uuid() AS id');
    const today = await tx.get<{ n: number }>('SELECT count(*) AS n FROM orders WHERE datetime(created_at) >= ?', [
      periodStart(0),
    ]);
    await tx.execute(
      `INSERT INTO orders (id, shop_id, number, kind, table_id, customer_id, customer_name, phone, address, rider,
                           delivery_fee, status, staff_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, datetime('now'))`,
      [
        id,
        shopId(),
        today.n + 1,
        o.kind,
        o.tableId ?? null,
        o.customerId ?? null,
        o.customerName || null,
        o.phone || null,
        o.address || null,
        o.rider || null,
        o.deliveryFee ?? 0,
        currentStaffId(),
      ],
    );
    return id;
  });
}

// Changes the details of a takeaway or delivery (customer, rider, fee).
export async function updateOrderDetails(orderId: string, o: NewOrder) {
  await db.execute(
    `UPDATE orders SET customer_id = ?, customer_name = ?, phone = ?, address = ?, rider = ?, delivery_fee = ? WHERE id = ?`,
    [o.customerId ?? null, o.customerName || null, o.phone || null, o.address || null, o.rider || null, o.deliveryFee ?? 0, orderId],
  );
}

// Adds one of a dish. A dish already waiting (not sent, no note) goes up by one.
export async function addDish(orderId: string, product: Product) {
  const waiting = await db.getOptional<{ id: string }>(
    `SELECT id FROM order_items WHERE order_id = ? AND product_id = ? AND sent_at IS NULL AND (note IS NULL OR note = '')`,
    [orderId, product.id],
  );
  if (waiting) {
    await db.execute('UPDATE order_items SET qty = qty + 1 WHERE id = ?', [waiting.id]);
  } else {
    await db.execute(
      `INSERT INTO order_items (id, shop_id, order_id, product_id, qty, unit_price, staff_id, created_at)
       VALUES (uuid(), ?, ?, ?, 1, ?, ?, datetime('now'))`,
      [shopId(), orderId, product.id, product.price ?? 0, currentStaffId()],
    );
  }
}

// − and + on a dish that is not sent yet. Reaching 0 takes it off.
export async function changeDishQty(itemId: string, change: number) {
  const item = await db.getOptional<{ qty: number }>('SELECT qty FROM order_items WHERE id = ? AND sent_at IS NULL', [itemId]);
  if (!item) return; // already sent: the kitchen is cooking it
  if (item.qty + change <= 0) await db.execute('DELETE FROM order_items WHERE id = ?', [itemId]);
  else await db.execute('UPDATE order_items SET qty = ? WHERE id = ?', [item.qty + change, itemId]);
}

export async function setDishNote(itemId: string, note: string) {
  await db.execute('UPDATE order_items SET note = ? WHERE id = ?', [note.trim() || null, itemId]);
}

// Sends every new dish of the order to the kitchen.
export async function sendToKitchen(orderId: string) {
  await db.execute(`UPDATE order_items SET sent_at = datetime('now') WHERE order_id = ? AND sent_at IS NULL`, [orderId]);
}

// The kitchen taps Ready on a ticket (the dishes sent together).
export async function markReady(orderId: string, sentAt: string) {
  await db.execute(
    `UPDATE order_items SET ready_at = datetime('now') WHERE order_id = ? AND sent_at = ? AND ready_at IS NULL`,
    [orderId, sentAt],
  );
}

// The waiter took the ready food to the table (or the customer picked it up).
export async function markServed(orderId: string) {
  await db.execute(
    `UPDATE order_items SET served_at = datetime('now') WHERE order_id = ? AND ready_at IS NOT NULL AND served_at IS NULL`,
    [orderId],
  );
}

// The table asked for the bill (tap again to undo).
export async function setBillAsked(orderId: string, asked: boolean) {
  await db.execute(`UPDATE orders SET bill_asked_at = ${asked ? "datetime('now')" : 'NULL'} WHERE id = ?`, [orderId]);
}

// A delivery left with the boda rider.
export async function markOut(orderId: string) {
  await db.execute(`UPDATE orders SET out_at = datetime('now') WHERE id = ?`, [orderId]);
  await markServed(orderId);
}

// Closes an order without a sale (the customer left, or it was a mistake).
export async function cancelOrder(orderId: string) {
  await db.writeTransaction(async (tx) => {
    await tx.execute('DELETE FROM order_items WHERE order_id = ? AND sent_at IS NULL', [orderId]);
    await tx.execute(`UPDATE orders SET status = 'cancelled', closed_at = datetime('now') WHERE id = ?`, [orderId]);
  });
}

// The order's dishes with their names, for the bill and receipts.
export type BillLine = { product_id: string; name: string; qty: number; unit_price: number; cost_price: number | null };
export async function billLines(orderId: string): Promise<BillLine[]> {
  return db.getAll<BillLine>(
    `SELECT i.product_id, p.name, SUM(i.qty) AS qty, i.unit_price, p.cost_price
     FROM order_items i JOIN products p ON p.id = i.product_id
     WHERE i.order_id = ?
     GROUP BY i.product_id, i.unit_price
     ORDER BY MIN(i.created_at)`,
    [orderId],
  );
}

// Pays the bill: saves a normal sale (so the Report, credit book and
// WhatsApp summary all see it), then closes the order and frees the table.
// Dishes don't come out of stock: a restaurant's menu has no stock count.
export async function payOrder(orderId: string, total: number, choice: CheckoutChoice) {
  const lines = (await billLines(orderId)).map((l) => ({
    product: { id: l.product_id, price: l.unit_price, cost_price: l.cost_price } as Product,
    qty: l.qty,
  }));
  return saveSale({
    lines,
    total,
    ...choice,
    noStock: true,
    alsoSave: async (tx, saleId) => {
      // Dishes not sent yet go to the kitchen now (a takeaway paid first).
      // Ready dishes count as taken; dishes still cooking stay in the kitchen.
      await tx.execute(`UPDATE order_items SET sent_at = datetime('now') WHERE order_id = ? AND sent_at IS NULL`, [orderId]);
      await tx.execute(
        `UPDATE order_items SET served_at = datetime('now') WHERE order_id = ? AND ready_at IS NOT NULL AND served_at IS NULL`,
        [orderId],
      );
      await tx.execute(`UPDATE orders SET status = 'paid', sale_id = ?, closed_at = datetime('now') WHERE id = ?`, [
        saleId,
        orderId,
      ]);
    },
  });
}

// ---------- Menu ----------

export type Dish = {
  id?: string;
  name: string;
  price: number;
  costPrice: number | null;
  category: string;
  emoji: string;
};

export async function saveDish(d: Dish) {
  if (d.id) {
    await db.execute('UPDATE products SET name = ?, price = ?, cost_price = ?, category = ?, emoji = ? WHERE id = ?', [
      d.name,
      d.price,
      d.costPrice,
      d.category,
      d.emoji || '🍽️',
      d.id,
    ]);
  } else {
    await db.execute(
      `INSERT INTO products (id, shop_id, name, unit, price, cost_price, category, emoji, low_stock_at, created_at)
       VALUES (uuid(), ?, ?, 'piece', ?, ?, ?, ?, 0, datetime('now'))`,
      [shopId(), d.name, d.price, d.costPrice, d.category, d.emoji || '🍽️'],
    );
  }
}

// The switch on the Menu: off = sold out for the rest of today.
export async function setSoldOut(productId: string, soldOut: boolean) {
  await db.execute('UPDATE products SET sold_out_on = ? WHERE id = ?', [soldOut ? todayKey() : null, productId]);
}

// ---------- Expenses ----------

export async function addExpense(amount: number, note: string, paidBy: string) {
  await db.execute(
    `INSERT INTO expenses (id, shop_id, amount, note, paid_by, staff_id, created_at)
     VALUES (uuid(), ?, ?, ?, ?, ?, datetime('now'))`,
    [shopId(), amount, note.trim() || null, paidBy, currentStaffId()],
  );
}

export async function removeExpense(id: string) {
  await db.execute('DELETE FROM expenses WHERE id = ?', [id]);
}

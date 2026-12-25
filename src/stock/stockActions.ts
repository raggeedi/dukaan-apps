import { currentStaffId, db, shopId } from '../db/database';
import type { Product } from '../db/schema';
import { foodName } from '../lib/foodNames';
import { roundQty, type Unit } from '../lib/units';
import { countId } from './countId';

// Stock changes made from the Stock screen. (Sales take stock out in
// src/sales/saveSale.ts.) Rule: never edit a stock row, only add a new one.

// Records one stock change, e.g. +12 when a delivery arrives (or +50 kg).
export async function addStockMove(productId: string, change: number, reason: 'restock' | 'adjust') {
  const qtyChange = roundQty(change);
  if (qtyChange === 0) return; // Nothing changed: no row needed.
  await db.execute(
    `INSERT INTO stock_moves (id, shop_id, product_id, qty_change, reason, staff_id, created_at)
     VALUES (uuid(), ?, ?, ?, ?, ?, datetime('now'))`,
    [shopId(), productId, qtyChange, reason, currentStaffId()],
  );
}

// "The shelf really has 8": adds the difference from what the app has now.
// Read inside the save, so a sale made meanwhile (on this or another phone)
// is counted, and the stock ends up at exactly the number typed.
// The row's id is made from the product and how many times it was counted, so
// when two phones with no internet both count it, only the first is kept
// online: what is missing from the shelf is not taken off twice.
export async function setCountedStock(productId: string, counted: number, wholePieces: boolean) {
  await db.writeTransaction(async (tx) => {
    const { onHand } = await tx.get<{ onHand: number | null }>(
      'SELECT SUM(qty_change) AS onHand FROM stock_moves WHERE product_id = ?',
      [productId],
    );
    // Round what was counted, not the difference: a product changed from kg to
    // pieces can have 24.5 in stock, and 8 on the shelf must become 8, not 8.5.
    const change = roundQty((wholePieces ? Math.round(counted) : counted) - (onHand ?? 0));
    if (change === 0) return;
    const rows = await tx.getAll<{ id: string }>("SELECT id FROM stock_moves WHERE product_id = ? AND reason = 'adjust'", [productId]);
    await tx.execute(
      `INSERT INTO stock_moves (id, shop_id, product_id, qty_change, reason, staff_id, created_at)
       VALUES (?, ?, ?, ?, 'adjust', ?, datetime('now'))`,
      [countId(productId, rows.map((row) => row.id)), shopId(), productId, change, currentStaffId()],
    );
  });
}

// Is a product with this name in the shop already? Two of one thing split its
// stock. Looks at the name as saved and as shown (Bread is also Rooti).
export async function sameProductName(name: string, exceptId = '') {
  const plain = (text: string | null) => (text ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  const all = await db.getAll<{ name: string | null }>('SELECT name FROM products WHERE archived_at IS NULL AND id != ?', [exceptId]);
  const same = all.find((p) => plain(p.name) === plain(name) || plain(foodName(p.name)) === plain(name));
  return same ? foodName(same.name) : '';
}

export type NewProduct = {
  name: string;
  unit: Unit; // by the piece, or measured: kg, metre, yard, litre
  price: number; // for a measured product: the price of 1 kg / metre / yard / litre
  costPrice: number | null; // buying price, optional
  category: string;
  emoji: string;
  photo: string | null; // a small photo (data: URL), shown instead of the emoji
  barcode: string;
  lowStockAt: number;
  startingStock: number;
};

// Adds a new product and, if given, its starting stock, in one transaction.
export async function createProduct(p: NewProduct) {
  await db.writeTransaction(async (tx) => {
    // We make the id here (not in SQL) because the stock row needs it too.
    const { id } = await tx.get<{ id: string }>('SELECT uuid() AS id');
    await tx.execute(
      `INSERT INTO products (id, shop_id, name, unit, barcode, price, cost_price, category, emoji, photo, low_stock_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
      [id, shopId(), p.name, p.unit, p.barcode || null, p.price, p.costPrice, p.category, p.emoji || '📦', p.photo, roundQty(p.lowStockAt)],
    );
    if (p.startingStock !== 0) {
      await tx.execute(
        `INSERT INTO stock_moves (id, shop_id, product_id, qty_change, reason, staff_id, created_at)
         VALUES (uuid(), ?, ?, ?, 'restock', ?, datetime('now'))`,
        [shopId(), id, roundQty(p.startingStock), currentStaffId()],
      );
    }
  });
}

// Saves a product's buying price (used to work out profit).
export async function setCostPrice(productId: string, cost: number) {
  await db.execute('UPDATE products SET cost_price = ? WHERE id = ?', [cost, productId]);
}

// Saves every change made on the Edit product form. Stock is not changed here:
// it only changes through stock moves (Restock), so its history stays right.
// A cashier never sees buying prices, so for them costPrice is left as it was.
export async function updateProduct(was: Product, p: Omit<NewProduct, 'startingStock'>, withCost: boolean) {
  await saveProductChanges(was, {
    name: p.name, unit: p.unit, barcode: p.barcode || null, price: p.price, category: p.category,
    emoji: p.emoji || '📦', photo: p.photo, low_stock_at: roundQty(p.lowStockAt),
    ...(withCost ? { cost_price: p.costPrice } : {}),
  });
}

// Saves only what the form changed. `was` is the product when the form opened:
// a new price (or new money) that came from another phone while the form was
// open must not go back to the old one because the name was fixed here.
export async function saveProductChanges(was: Product, now: Partial<Product>) {
  const changed = (Object.keys(now) as (keyof Product)[]).filter((col) => (now[col] ?? null) !== (was[col] ?? null));
  if (changed.length === 0) return;
  await db.execute(`UPDATE products SET ${changed.map((col) => `${col} = ?`).join(', ')} WHERE id = ?`, [...changed.map((col) => now[col] ?? null), was.id]);
}

// "Deletes" a product: it disappears from Sell and Stock, but the row stays,
// so old sales, receipts and reports still show its name.
export async function archiveProduct(id: string) {
  await db.execute(`UPDATE products SET archived_at = datetime('now'), barcode = NULL WHERE id = ?`, [id]);
}

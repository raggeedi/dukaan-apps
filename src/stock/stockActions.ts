import { currentStaffId, db, shopId } from '../db/database';
import { roundQty, type Unit } from '../lib/units';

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
export async function setCountedStock(productId: string, counted: number, wholePieces: boolean) {
  await db.writeTransaction(async (tx) => {
    const { onHand } = await tx.get<{ onHand: number | null }>(
      'SELECT SUM(qty_change) AS onHand FROM stock_moves WHERE product_id = ?',
      [productId],
    );
    let change = roundQty(counted - (onHand ?? 0));
    if (wholePieces) change = Math.round(change);
    if (change === 0) return;
    await tx.execute(
      `INSERT INTO stock_moves (id, shop_id, product_id, qty_change, reason, staff_id, created_at)
       VALUES (uuid(), ?, ?, ?, 'adjust', ?, datetime('now'))`,
      [shopId(), productId, change, currentStaffId()],
    );
  });
}

export type NewProduct = {
  name: string;
  unit: Unit; // by the piece, or measured: kg, metre, yard
  price: number; // for a measured product: the price of 1 kg / metre / yard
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
export async function updateProduct(id: string, p: Omit<NewProduct, 'startingStock'>, withCost: boolean) {
  await db.execute(
    `UPDATE products SET name = ?, unit = ?, barcode = ?, price = ?, category = ?, emoji = ?, photo = ?, low_stock_at = ?
     ${withCost ? ', cost_price = ?' : ''} WHERE id = ?`,
    [
      p.name, p.unit, p.barcode || null, p.price, p.category, p.emoji || '📦', p.photo, roundQty(p.lowStockAt),
      ...(withCost ? [p.costPrice] : []),
      id,
    ],
  );
}

// "Deletes" a product: it disappears from Sell and Stock, but the row stays,
// so old sales, receipts and reports still show its name.
export async function archiveProduct(id: string) {
  await db.execute(`UPDATE products SET archived_at = datetime('now'), barcode = NULL WHERE id = ?`, [id]);
}

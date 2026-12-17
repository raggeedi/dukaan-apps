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

export type NewProduct = {
  name: string;
  unit: Unit; // sold by the piece or by weight (kg)
  price: number; // for a kg product: the price of 1 kg
  costPrice: number | null; // buying price, optional
  category: string;
  emoji: string;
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
      `INSERT INTO products (id, shop_id, name, unit, barcode, price, cost_price, category, emoji, low_stock_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
      [id, shopId(), p.name, p.unit, p.barcode || null, p.price, p.costPrice, p.category, p.emoji || '📦', roundQty(p.lowStockAt)],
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

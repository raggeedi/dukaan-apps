import { db, DEMO_SHOP_ID } from '../db/database';
import type { CartLine } from '../cart/useCart';

// All the ways the app changes stock live in this one file, so the
// rule "never edit a stock row, only add a new one" is easy to see.

// Records one stock change, e.g. +12 when a delivery arrives.
export async function addStockMove(productId: string, qtyChange: number, reason: 'restock' | 'adjust') {
  if (qtyChange === 0) return; // Nothing changed: no row needed.
  await db.execute(
    `INSERT INTO stock_moves (id, shop_id, product_id, qty_change, reason, created_at)
     VALUES (uuid(), ?, ?, ?, ?, datetime('now'))`,
    [DEMO_SHOP_ID, productId, qtyChange, reason],
  );
}

// Takes the sold items out of stock: one "-qty" row per cart line.
// It is one transaction, so either every line is recorded or none is.
export async function removeSoldStock(lines: CartLine[]) {
  await db.writeTransaction(async (tx) => {
    for (const line of lines) {
      await tx.execute(
        `INSERT INTO stock_moves (id, shop_id, product_id, qty_change, reason, created_at)
         VALUES (uuid(), ?, ?, ?, 'sale', datetime('now'))`,
        [DEMO_SHOP_ID, line.product.id, -line.qty],
      );
    }
  });
}

export type NewProduct = {
  name: string;
  price: number;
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
      `INSERT INTO products (id, shop_id, name, barcode, price, category, emoji, low_stock_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
      [id, DEMO_SHOP_ID, p.name, p.barcode || null, p.price, p.category, p.emoji || '📦', p.lowStockAt],
    );
    if (p.startingStock !== 0) {
      await tx.execute(
        `INSERT INTO stock_moves (id, shop_id, product_id, qty_change, reason, created_at)
         VALUES (uuid(), ?, ?, ?, 'restock', datetime('now'))`,
        [DEMO_SHOP_ID, id, p.startingStock],
      );
    }
  });
}

import { PowerSyncDatabase } from '@powersync/web';
import { AppSchema } from './schema';

// The one local database for the whole app. It is a real SQLite file
// stored inside the browser, so it survives closing the app and works offline.
export const db = new PowerSyncDatabase({
  schema: AppSchema,
  database: { dbFilename: 'dukaan.sqlite' },
});

// Until Supabase is set up, every product belongs to this pretend shop.
export const DEMO_SHOP_ID = '00000000-0000-0000-0000-000000000001';

// Fills an empty database with a few products, so the Sell screen has
// something to show the first time you open the app.
export async function seedDemoProducts() {
  const row = await db.get<{ count: number }>('SELECT count(*) AS count FROM products');
  if (row.count > 0) return; // Already has products: do nothing.

  const demo: [string, number, string, string][] = [
    // name,          price, category, emoji
    ['Mandazi', 500, 'Food', '🍩'],
    ['Eggs', 600, 'Food', '🥚'],
    ['Bread', 5500, 'Food', '🍞'],
    ['Soda 500ml', 2000, 'Drinks', '🥤'],
    ['Water 500ml', 1000, 'Drinks', '💧'],
    ['Milk 500ml', 2000, 'Drinks', '🥛'],
    ['Sugar 1kg', 4500, 'Food', '🍚'],
    ['Cooking oil 1L', 9000, 'Food', '🛢️'],
    ['Maize flour 2kg', 7000, 'Food', '🌽'],
    ['Soap bar', 3500, 'Home', '🧼'],
    ['Matchbox', 200, 'Home', '🔥'],
    ['Airtime 1000', 1000, 'Home', '📱'],
  ];

  // A transaction means "all of these inserts happen, or none do".
  await db.writeTransaction(async (tx) => {
    for (const [name, price, category, emoji] of demo) {
      await tx.execute(
        `INSERT INTO products (id, shop_id, name, price, category, emoji, low_stock_at, created_at)
         VALUES (uuid(), ?, ?, ?, ?, ?, 5, datetime('now'))`,
        [DEMO_SHOP_ID, name, price, category, emoji],
      );
    }
  });
}

// Gives each demo product a starting stock count, so the Stock screen has
// numbers to show. A few products start low on purpose, to show the warning.
export async function seedDemoStock() {
  const row = await db.get<{ count: number }>('SELECT count(*) AS count FROM stock_moves');
  if (row.count > 0) return; // Stock already recorded: do nothing.

  const products = await db.getAll<{ id: string; name: string }>('SELECT id, name FROM products');
  const lowOnes = ['Bread', 'Matchbox', 'Cooking oil 1L'];

  await db.writeTransaction(async (tx) => {
    for (const p of products) {
      const qty = lowOnes.includes(p.name) ? 3 : 24;
      await tx.execute(
        `INSERT INTO stock_moves (id, shop_id, product_id, qty_change, reason, created_at)
         VALUES (uuid(), ?, ?, ?, 'restock', datetime('now'))`,
        [DEMO_SHOP_ID, p.id, qty],
      );
    }
  });
}

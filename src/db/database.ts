import { PowerSyncDatabase } from '@powersync/web';
import { AppSchema } from './schema';

// The one local database for the whole app. It is a real SQLite file
// stored inside the browser, so it survives closing the app and works offline.
export const db = new PowerSyncDatabase({
  schema: AppSchema,
  database: { dbFilename: 'dukaan.sqlite' },
});

// Before you log in, everything belongs to this pretend shop that only
// lives on this phone. After logging in, the real online shop's id is saved
// on the phone and used for every new row instead.
export const LOCAL_SHOP_ID = '00000000-0000-0000-0000-000000000001';
const SHOP_KEY = 'dukaan.shopId';

// The shop that new rows belong to.
export function shopId(): string {
  return localStorage.getItem(SHOP_KEY) ?? LOCAL_SHOP_ID;
}
export function setShopId(id: string | null) {
  if (id) localStorage.setItem(SHOP_KEY, id);
  else localStorage.removeItem(SHOP_KEY);
}

// Who is using the app right now (their staff id), so sales, credit payments
// and restocks can remember who made them. Set by src/session/SessionContext.tsx.
let currentStaff: string | null = null;
export const currentStaffId = () => currentStaff;
export const setCurrentStaffId = (id: string | null) => {
  currentStaff = id;
};

// On a phone logged in to the online shop: the person's role there
// ('owner' or 'cashier') and their login id. Empty on offline-only phones.
const ROLE_KEY = 'dukaan.role';
const USER_KEY = 'dukaan.userId';
export const onlineRole = () => localStorage.getItem(ROLE_KEY) as 'owner' | 'cashier' | null;
export const onlineUserId = () => localStorage.getItem(USER_KEY);
export function setOnlineLogin(role: string | null, userId: string | null) {
  if (role) localStorage.setItem(ROLE_KEY, role);
  else localStorage.removeItem(ROLE_KEY);
  if (userId) localStorage.setItem(USER_KEY, userId);
  else localStorage.removeItem(USER_KEY);
}

// Is this login another person's than the one this phone's shop was opened with?
// A worker's "confirm your email" or "new password" link, opened on the owner's
// phone, logs that worker in there without the app being asked.
export const isOtherLogin = (userId: string) => isOnlineShop() && !!onlineUserId() && onlineUserId() !== userId;

// True once this phone is linked to an online shop.
export const isOnlineShop = () => shopId() !== LOCAL_SHOP_ID;

// Fills an empty database with a few products, so the Sell screen has
// something to show the first time you open the app.
export async function seedDemoProducts() {
  const row = await db.get<{ count: number }>('SELECT count(*) AS count FROM products');
  if (row.count > 0) return; // Already has products: do nothing.

  const demo: [string, number, string, string, ('piece' | 'kg')?][] = [
    // name,          price, category, emoji, unit (kg = sold by weight, price per kg)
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
    ['Rice', 4800, 'Food', '🍚', 'kg'],
    ['Beans', 4000, 'Food', '🫘', 'kg'],
  ];

  // A transaction means "all of these inserts happen, or none do".
  await db.writeTransaction(async (tx) => {
    for (const [name, price, category, emoji, unit = 'piece'] of demo) {
      await tx.execute(
        `INSERT INTO products (id, shop_id, name, unit, price, category, emoji, low_stock_at, created_at)
         VALUES (uuid(), ?, ?, ?, ?, ?, ?, 5, datetime('now'))`,
        [LOCAL_SHOP_ID, name, unit, price, category, emoji],
      );
    }
  });
}

// Demo buying prices, so the Report can show profit. Only fills products
// that have no buying price yet, so it never overwrites one you typed.
export async function seedDemoCosts() {
  const costs: [string, number][] = [
    ['Mandazi', 300], ['Eggs', 450], ['Bread', 4500], ['Soda 500ml', 1500],
    ['Water 500ml', 600], ['Milk 500ml', 1500], ['Sugar 1kg', 3800],
    ['Cooking oil 1L', 7500], ['Maize flour 2kg', 5800], ['Soap bar', 2800],
    ['Matchbox', 120], ['Airtime 1000', 950], ['Rice', 4000], ['Beans', 3200],
  ];
  await db.writeTransaction(async (tx) => {
    for (const [name, cost] of costs) {
      await tx.execute(
        'UPDATE products SET cost_price = ? WHERE name = ? AND shop_id = ? AND cost_price IS NULL',
        [cost, name, LOCAL_SHOP_ID],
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
        [LOCAL_SHOP_ID, p.id, qty],
      );
    }
  });
}

// Two sample clients, so the checkout has someone to pick the first time.
export async function seedDemoCustomers() {
  const row = await db.get<{ count: number }>('SELECT count(*) AS count FROM customers');
  if (row.count > 0) return;
  await db.writeTransaction(async (tx) => {
    for (const [name, phone] of [
      ['Mama Aisha', '0772 123456'],
      ['John Okello', '0701 987654'],
    ]) {
      await tx.execute(
        `INSERT INTO customers (id, shop_id, name, phone, created_at)
         VALUES (uuid(), ?, ?, ?, datetime('now'))`,
        [LOCAL_SHOP_ID, name, phone],
      );
    }
  });
}

// Makes sure the shop row and one owner exist. Runs every time the app
// opens, but only adds rows when they are missing.
export async function ensureShopAndOwner() {
  await db.writeTransaction(async (tx) => {
    const shop = await tx.getOptional('SELECT id FROM shops WHERE id = ?', [LOCAL_SHOP_ID]);
    if (!shop) {
      await tx.execute(
        `INSERT INTO shops (id, name, currency, created_at) VALUES (?, 'My Shop', 'UGX', datetime('now'))`,
        [LOCAL_SHOP_ID],
      );
    }
    const owner = await tx.getOptional("SELECT id FROM staff WHERE role = 'owner'");
    if (!owner) {
      await tx.execute(
        `INSERT INTO staff (id, shop_id, name, role, created_at) VALUES (uuid(), ?, 'Owner', 'owner', datetime('now'))`,
        [LOCAL_SHOP_ID],
      );
    }
  });
}

// After "Clear demo data" we remember it on this device, so the demo
// products, clients and sales are not added again next time.
const DEMO_CLEARED_KEY = 'dukaan.demoCleared';
export const demoWasCleared = () => localStorage.getItem(DEMO_CLEARED_KEY) === '1';
export const markDemoCleared = () => localStorage.setItem(DEMO_CLEARED_KEY, '1');

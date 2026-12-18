import { db, shopId, markDemoCleared } from '../db/database';
import { hashPin } from '../lib/pin';
import { decimalsOf } from '../lib/money';
import { readJson } from '../lib/shopMoney';

// Saves the shop's name.
export async function saveShop(name: string) {
  // There is only one shop on a phone, so every shop row is updated.
  await db.execute('UPDATE shops SET name = ?', [name]);
}

export type MoneySettings = {
  country: string; // 'UG', 'SO' ... or 'OTHER'
  currency: string; // the main money
  extras: string[]; // other money also taken
  rates: Record<string, number>; // "how many for $1"
  methods: string[]; // ways to pay switched on
  // Change every price from the old money at these rates ("how many for $1").
  convertFrom?: { code: string; perDollar: Record<string, number> };
};

// Saves More → Money and payments.
// Prices are saved in the money's smallest unit (cents for the dollar), so
// going from shillings to dollars (or back) changes every price by 100 to
// keep it the same number on screen: 5,000 stays 5,000 and $6.50 stays 6.50.
// Old sales are not changed.
export async function saveMoneySettings(m: MoneySettings) {
  const old = await db.getOptional<{ currency: string | null }>('SELECT currency FROM shops LIMIT 1');
  const shift = decimalsOf(m.currency) - decimalsOf(old?.currency ?? 'UGX');
  await db.writeTransaction(async (tx) => {
    await tx.execute(
      'UPDATE shops SET country = ?, currency = ?, extra_currencies = ?, rates = ?, pay_methods = ?',
      [m.country, m.currency, JSON.stringify(m.extras), JSON.stringify(m.rates), JSON.stringify(m.methods)],
    );
    if (m.convertFrom) {
      // 5,500 UGX at $1 = 3,700 → $1.49 (saved as 149 cents).
      const { code, perDollar } = m.convertFrom;
      const from = code === 'USD' ? 1 : perDollar[code];
      const to = m.currency === 'USD' ? 1 : perDollar[m.currency];
      const factor = (to / from) * 10 ** shift;
      await tx.execute(
        `UPDATE products SET price = CAST(round(price * ?) AS INTEGER),
           cost_price = CASE WHEN cost_price IS NULL THEN NULL ELSE CAST(round(cost_price * ?) AS INTEGER) END`,
        [factor, factor],
      );
    } else if (shift !== 0) {
      const factor = 10 ** shift;
      await tx.execute(
        `UPDATE products SET price = CAST(round(price * ?) AS INTEGER),
           cost_price = CASE WHEN cost_price IS NULL THEN NULL ELSE CAST(round(cost_price * ?) AS INTEGER) END`,
        [factor, factor],
      );
    }
  });
}

// Saves today's rate(s) typed at checkout: { SOS: 26000 } means $1 = 26,000.
export async function saveRates(rates: Record<string, number>) {
  const shop = await db.getOptional<{ rates: string | null }>('SELECT rates FROM shops LIMIT 1');
  const all = { ...readJson<Record<string, number>>(shop?.rates, {}), ...rates };
  await db.execute('UPDATE shops SET rates = ?', [JSON.stringify(all)]);
}

// Adds a category of the shop's own (e.g. "Bakhuur") to the list.
export async function addShopCategory(name: string) {
  const shop = await db.getOptional<{ categories: string | null }>('SELECT categories FROM shops LIMIT 1');
  const list = readJson<string[]>(shop?.categories, []);
  if (list.includes(name)) return;
  await db.execute('UPDATE shops SET categories = ?', [JSON.stringify([...list, name])]);
}

// Adds a staff member. The PIN is scrambled (hashed) before saving.
// The email is optional: with it, the worker can log in on their own phone.
export async function addStaff(name: string, role: 'owner' | 'cashier', pin: string, email = '') {
  const { id } = await db.get<{ id: string }>('SELECT uuid() AS id');
  const pinHash = pin ? await hashPin(pin, id) : null;
  await db.execute(
    `INSERT INTO staff (id, shop_id, name, role, pin_hash, email, created_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`,
    [id, shopId(), name, role, pinHash, email.trim().toLowerCase() || null],
  );
}

// Sets or changes a worker's email ('' removes it).
export async function setStaffEmail(staffId: string, email: string) {
  await db.execute('UPDATE staff SET email = ? WHERE id = ?', [email.trim().toLowerCase() || null, staffId]);
}

// Sets or changes someone's PIN ('' removes it).
export async function setStaffPin(staffId: string, pin: string) {
  const pinHash = pin ? await hashPin(pin, staffId) : null;
  await db.execute('UPDATE staff SET pin_hash = ? WHERE id = ?', [pinHash, staffId]);
}

export async function removeStaff(staffId: string) {
  await db.execute("DELETE FROM staff WHERE id = ? AND role <> 'owner'", [staffId]);
}

// Deletes everything made for the demo: sales, clients, the credit book,
// stock history and, if asked, the products too. Shop settings and staff stay.
// Then it remembers on this phone not to add the demo data again.
export async function clearDemoData(alsoProducts: boolean) {
  await db.writeTransaction(async (tx) => {
    // Restaurant orders point at sales and clients, so they go first.
    await tx.execute('DELETE FROM order_items');
    await tx.execute('DELETE FROM orders');
    await tx.execute('DELETE FROM expenses');
    await tx.execute('DELETE FROM sale_items');
    await tx.execute('DELETE FROM sales');
    await tx.execute('DELETE FROM credit_entries');
    await tx.execute('DELETE FROM customers');
    await tx.execute('DELETE FROM stock_moves');
    if (alsoProducts) await tx.execute('DELETE FROM products');
  });
  markDemoCleared();
}

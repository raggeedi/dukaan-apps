import { costTypesText, readCostTypes } from '../costs/costTypes';
import { db, shopId, markDemoCleared } from '../db/database';

// The shop row this phone uses now. On the first phone of an online shop the
// old offline row is still there next to the online one, and can be out of
// date (another phone changed the money), so always pick the current shop.
const CURRENT_SHOP = 'FROM shops ORDER BY id = ? DESC LIMIT 1';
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
// keep it the same number on screen: 5,000 stays 5,000 and $6.50 stays 6.50
// (or the owner changes them at today's rate). Old sales change the same way.
export async function saveMoneySettings(m: MoneySettings) {
  await db.writeTransaction(async (tx) => {
    // The money the amounts are in now, read inside the transaction, so two
    // saves close together can't both scale the same amounts.
    const old = await tx.getOptional<{ currency: string | null }>(`SELECT currency ${CURRENT_SHOP}`, [shopId()]);
    const oldCode = old?.currency ?? 'UGX';
    const shift = decimalsOf(m.currency) - decimalsOf(oldCode);
    await tx.execute(
      'UPDATE shops SET country = ?, currency = ?, extra_currencies = ?, rates = ?, pay_methods = ?',
      [m.country, m.currency, JSON.stringify(m.extras), JSON.stringify(m.rates), JSON.stringify(m.methods)],
    );
    // Every saved amount changes by the same factor: prices, old sales, the
    // credit book, expenses and orders. Changing at the rate: 5,500 UGX at
    // $1 = 3,700 → $1.49 (saved as 149 cents). Keeping the numbers: 5,500 UGX
    // → $5,500.00 (only the cents are added).
    let factor = 10 ** shift;
    let rateFactor = 1; // the money itself, without the cents
    // Only when the amounts really are still in that money: a second save
    // (the screen not redrawn yet) must not change them again.
    if (m.convertFrom && m.convertFrom.code === oldCode && oldCode !== m.currency) {
      const { code, perDollar } = m.convertFrom;
      const from = code === 'USD' ? 1 : perDollar[code];
      const to = m.currency === 'USD' ? 1 : perDollar[m.currency];
      // Never scale by a missing rate: that would turn every amount into nothing.
      if (from > 0 && to > 0) {
        rateFactor = to / from;
        factor = rateFactor * 10 ** shift;
      }
    }
    if (factor !== 1) await scaleAllMoney(tx, factor, rateFactor);
  });
}

type Tx = Parameters<Parameters<typeof db.writeTransaction>[0]>[0];

// Changes every saved amount by one factor: prices, old sales, the credit
// book, expenses and orders. rateFactor is the money part without the cents,
// used for the rate saved on sales paid in other money.
async function scaleAllMoney(tx: Tx, factor: number, rateFactor: number) {
  const scale = (col: string) => `${col} = CASE WHEN ${col} IS NULL THEN NULL ELSE CAST(round(${col} * ?) AS INTEGER) END`;
  // An amount in the credit book or a cost can't be nothing: the database
  // refuses 0, and kept 100 Sh.So as 100 cents ($1.00). It becomes 1 cent.
  const scaleNotZero = (col: string) =>
    `${col} = CASE WHEN ${col} <> 0 AND CAST(round(${col} * ?1) AS INTEGER) = 0 THEN (CASE WHEN ${col} < 0 THEN -1 ELSE 1 END)
       ELSE CAST(round(${col} * ?1) AS INTEGER) END`;
  const update = (table: string, cols: string[]) =>
    tx.execute(`UPDATE ${table} SET ${cols.map(scale).join(', ')}`, cols.map(() => factor));
  await update('products', ['price', 'cost_price']);
  await update('sale_items', ['unit_price', 'unit_cost']);
  await tx.execute(`UPDATE credit_entries SET ${scaleNotZero('amount')}`, [factor]);
  await tx.execute(`UPDATE expenses SET ${scaleNotZero('amount')}`, [factor]);
  await update('expenses', ['unit_price']);
  // Usual prices and monthly amounts of the restaurant's cost types.
  const shops = await tx.getAll<{ id: string; cost_types: string | null }>('SELECT id, cost_types FROM shops');
  for (const shop of shops) {
    if (!shop.cost_types) continue;
    const types = readCostTypes(shop.cost_types).map((ty) => (ty.price ? { ...ty, price: Math.round(ty.price * factor) } : ty));
    await tx.execute('UPDATE shops SET cost_types = ? WHERE id = ?', [costTypesText(types), shop.id]);
  }
  await update('orders', ['delivery_fee']);
  await update('order_items', ['unit_price']);
  // A sale paid in other money keeps what was handed over; its rate is
  // "1 of the shop's money = this many": $1 = 26,000 instead of 1 UGX = 7.
  await tx.execute(
    `UPDATE sales SET ${['total', 'cash_given', 'change_given', 'book_change', 'mobile_amount'].map(scale).join(', ')},
       paid_rate = CASE WHEN paid_rate IS NULL THEN NULL ELSE paid_rate / ? END`,
    [factor, factor, factor, factor, factor, rateFactor],
  );
}

// "Prices are still in another money": the numbers on screen are really in
// another money (e.g. 5,500 shown as $5,500.00 is really 5,500 UGX). Changes
// them, and the old sales, to the shop's money at today's rate: $1.49.
export async function fixPricesFromMoney(from: string, perDollar: Record<string, number>) {
  const shop = await db.getOptional<{ currency: string | null }>(`SELECT currency ${CURRENT_SHOP}`, [shopId()]);
  const to = shop?.currency ?? 'UGX';
  const rateFrom = from === 'USD' ? 1 : perDollar[from];
  const rateTo = to === 'USD' ? 1 : perDollar[to];
  if (!(rateFrom > 0) || !(rateTo > 0)) return;
  const rateFactor = rateTo / rateFrom;
  await db.writeTransaction((tx) => scaleAllMoney(tx, rateFactor, rateFactor));
}

// Saves today's rate(s) typed at checkout: { SOS: 26000 } means $1 = 26,000.
export async function saveRates(rates: Record<string, number>) {
  const shop = await db.getOptional<{ rates: string | null }>(`SELECT rates ${CURRENT_SHOP}`, [shopId()]);
  const all = { ...readJson<Record<string, number>>(shop?.rates, {}), ...rates };
  await db.execute('UPDATE shops SET rates = ?', [JSON.stringify(all)]);
}

// Adds a category of the shop's own (e.g. "Bakhuur") to the list.
export async function addShopCategory(name: string) {
  const shop = await db.getOptional<{ categories: string | null }>(`SELECT categories ${CURRENT_SHOP}`, [shopId()]);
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

// The owner's row in Staff is made on the phone the shop was made on, and goes
// online once the shop is approved. If the owner logged out while waiting, or
// carried on with another phone, it never arrived: Staff had no Owner, no PIN
// could be set, and after switching to a cashier there was no way back.
// Called on the owner's phone when everything online has come down. The row's
// id is the shop's id, so two phones can't make two of them.
export async function ensureOnlineOwner() {
  await db.writeTransaction(async (tx) => {
    if (await tx.getOptional("SELECT id FROM staff WHERE role = 'owner'")) return;
    await tx.execute(
      `INSERT INTO staff (id, shop_id, name, role, created_at) VALUES (?, ?, 'Owner', 'owner', datetime('now'))`,
      [shopId(), shopId()],
    );
  });
}

// A new shop's Owner row gets the shop's id too, on the phone it is made on.
// Otherwise that row (a random id) and the one another phone adds meanwhile
// (see above) would be two Owners, the second one without a PIN.
export async function ownerGetsShopId(newShopId: string) {
  await db.writeTransaction(async (tx) => {
    const owner = await tx.getOptional<{ id: string; shop_id: string; name: string; created_at: string }>(
      "SELECT id, shop_id, name, created_at FROM staff WHERE role = 'owner' AND pin_hash IS NULL",
    );
    if (!owner || owner.id === newShopId) return;
    // Real work already has this Owner's name on it: leave it.
    for (const table of ['sales', 'credit_entries', 'stock_moves', 'orders', 'expenses'])
      if (await tx.getOptional(`SELECT id FROM ${table} WHERE staff_id = ? LIMIT 1`, [owner.id])) return;
    await tx.execute('DELETE FROM staff WHERE id = ?', [owner.id]);
    await tx.execute("INSERT INTO staff (id, shop_id, name, role, created_at) VALUES (?, ?, ?, 'owner', ?)", [newShopId, owner.shop_id, owner.name, owner.created_at]);
  });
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

// Removing a worker hides them and takes away their PIN and login, but keeps
// the row, so their name stays on the sales, credit and stock they did.
export async function removeStaff(staffId: string) {
  await db.execute(
    "UPDATE staff SET removed_at = datetime('now'), email = NULL, pin_hash = NULL WHERE id = ? AND role <> 'owner'",
    [staffId],
  );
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

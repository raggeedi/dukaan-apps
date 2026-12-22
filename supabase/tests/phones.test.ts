// Two or more phones of one restaurant, some without internet, using the
// app's own code against the real database rules (see phones.ts).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { as, asAdminSql, freshDatabase, id, makeLogin, pool, type Login } from './db';

// PowerSync's web version needs a browser; its common part has all we need.
vi.mock('@powersync/web', () => import('@powersync/common'));
vi.mock('@powersync/react', async () => ({ useQuery: (await import('./phones')).useQueryNow }));
vi.mock('../../src/sync/supabase', async () => ({ supabase: (await import('./phones')).phoneSupabase, POWERSYNC_URL: 'https://ps' }));
vi.mock('../../src/access/access', () => ({ currentAccess: () => ({ kind: 'active' }), refreshAccess: async () => true }));
vi.mock('../../src/db/database', async () => {
  const { phoneDb, phoneInHand } = await import('./phones');
  return {
    db: phoneDb,
    LOCAL_SHOP_ID: 'local',
    shopId: () => phoneInHand().storage.get('dukaan.shopId'),
    currentStaffId: () => phoneInHand().staffId,
    markDemoCleared: () => {},
    demoWasCleared: () => true,
  };
});
globalThis.document = { documentElement: {} } as unknown as Document;
globalThis.localStorage = { getItem: () => null } as unknown as Storage; // each phone brings its own (use)

const { bringDown, makePhone, phoneDb, sendUp, use } = await import('./phones');
const { SupabaseConnector, refusedChanges } = await import('../../src/sync/connector');
const orders = await import('../../src/restaurant/orderActions');
const { saveSale } = await import('../../src/sales/saveSale');
const { useCosts } = await import('../../src/costs/useCosts');
const costs = await import('../../src/costs/costActions');
const { changeCostTypes } = await import('../../src/costs/costTypes');
const { recordRepayment, addCustomer } = await import('../../src/customers/customerActions');
const { saveMoneySettings, clearDemoData } = await import('../../src/settings/settingsActions');
const { setSoldOut, saveDish } = await import('../../src/restaurant/restaurantActions');
type Phone = import('./phones').Phone;
type Product = import('../../src/db/schema').Product;

let shop: string, boss: Phone, amina: Phone, bilal: Phone;
let ownerLogin: Login, aminaLogin: Login, bilalLogin: Login, admin: Login;
const connector = new SupabaseConnector();
const START = '2000-01-01 00:00:00';
const END = '9999-12-31 00:00:00';

beforeAll(async () => {
  await freshDatabase();
  admin = await makeLogin('admin');
  await asAdminSql('insert into app_admins (user_id) values ($1)', [admin.id]);
});
afterAll(async () => {
  await pool?.end();
});

// A new restaurant for each test: the owner's phone and two waiters' phones,
// with tea (1,000, costs 300) and rice by the plate (8,000, costs 5,000).
beforeEach(async () => {
  shop = id();
  ownerLogin = await makeLogin('boss');
  aminaLogin = await makeLogin('amina');
  bilalLogin = await makeLogin('bilal');
  await as(ownerLogin, `insert into shops (id, name, owner_id, business_type) values ($1, 'Suuq', $2, 'restaurant')`, [shop, ownerLogin.id]);
  await as(admin, 'select admin_approve_shop($1)', [shop]);
  const staff = [id(), id(), id()];
  await as(ownerLogin, `insert into staff (id, shop_id, name, role) values ($1, $2, 'Boss', 'owner')`, [staff[0], shop]);
  for (const [i, login] of [aminaLogin, bilalLogin].entries()) {
    await as(ownerLogin, `insert into staff (id, shop_id, name, role, email) values ($1, $2, $3, 'cashier', $4)`, [staff[i + 1], shop, `W${i}`, login.email]);
    await as(login, 'select join_shop_by_invite()');
  }
  await as(ownerLogin, `insert into products (id, shop_id, name, unit, price, cost_price) values ($1, $3, 'Tea', 'piece', 1000, 300), ($2, $3, 'Rice', 'kg', 8000, 5000)`, [id(), id(), shop]);
  boss = makePhone('boss', ownerLogin, 'owner', staff[0], shop);
  amina = makePhone('amina', aminaLogin, 'cashier', staff[1], shop);
  bilal = makePhone('bilal', bilalLogin, 'cashier', staff[2], shop);
  await everyoneOnline();
});

async function online(...phones: Phone[]) {
  for (const p of phones) await sendUp(p, connector);
  for (const p of phones) await bringDown(p);
}
const everyoneOnline = () => online(boss, amina, bilal);

const dish = (name: string) => phoneDb.get<Product>('SELECT * FROM products WHERE name = ?', [name]);
const line = async (name: string, qty: number) => ({ product: await dish(name), qty });
const items = (orderId: string) =>
  phoneDb.getAll<import('../../src/restaurant/orderActions').OrderLine>('SELECT i.*, p.name FROM order_items i JOIN products p ON p.id = i.product_id WHERE order_id = ? ORDER BY p.name, i.qty', [orderId]);
const cash = { customerId: null, paidBy: 'cash', clientCredit: 0, keepExtra: false, noStock: true } as const;

// Pays an order the way the Sell screen does.
async function pay(orderId: string, how: Partial<Parameters<typeof saveSale>[0]> = {}) {
  await new Promise((r) => setTimeout(r, 3)); // no two people tap in the same thousandth of a second
  const lines = await orders.orderCartLines(orderId);
  const total = lines.reduce((sum, l) => sum + Math.round(l.qty * (l.product.price ?? 0)), 0);
  return saveSale({ ...cash, cashGiven: total, ...how, lines, total, ...orders.orderPayment(orderId, total) });
}
const count = async (table: string) => Number((await asAdminSql<{ n: string }>(`select count(*) as n from ${table} where shop_id = $1`, [shop]))[0].n);
const report = (phone: Phone) => {
  use(phone);
  return useCosts(START, END);
};
// Every phone shows what is online, and nothing was refused.
async function allAgree() {
  await everyoneOnline();
  await everyoneOnline();
  for (const table of ['sales', 'sale_items', 'orders', 'order_items', 'credit_entries'])
    for (const p of [boss, amina, bilal]) {
      use(p);
      expect(await phoneDb.getAll(`SELECT count(*) AS n FROM ${table}`), `${table} on ${p.name}`).toEqual([{ n: await count(table) }]);
    }
}
const refused = (phone: Phone) => {
  use(phone);
  return refusedChanges();
};

describe('two phones and one table', () => {
  let order: string;
  beforeEach(async () => {
    use(amina);
    order = await orders.saveOrder([await line('Tea', 2), await line('Rice', 1)], '4');
    await everyoneOnline();
  });

  it('both take the payment with no internet: one sale, and the second waiter is told', async () => {
    use(amina);
    await pay(order);
    use(bilal);
    await pay(order, { paidBy: 'evc', cashGiven: null });
    await allAgree();
    const sales = await asAdminSql('select total, paid_by from sales where shop_id = $1', [shop]);
    expect(sales).toEqual([{ total: 10000, paid_by: 'cash' }]);
    expect(await count('sale_items')).toBe(2);
    expect(await asAdminSql('select status, sale_id from orders where id = $1', [order])).toEqual([{ status: 'paid', sale_id: order }]);
    expect(refused(amina)).toEqual([]);
    expect(refused(bilal)).toHaveLength(1);
    expect(report(boss)).toMatchObject({ sales: 10000, food: 5600, profit: 4400 });
  });

  it('the owner is the second one, for a client who owes: the client owes nothing', async () => {
    use(boss);
    const halima = await addCustomer('Halima', '');
    await everyoneOnline();
    use(amina);
    await pay(order);
    use(boss);
    await pay(order, { customerId: halima, cashGiven: 4000 });
    await online(amina);
    await allAgree();
    expect(await count('sales')).toBe(1);
    expect(await count('credit_entries')).toBe(0);
    expect(await asAdminSql('select paid_by, customer_id from sales where shop_id = $1', [shop])).toEqual([{ paid_by: 'cash', customer_id: null }]);
  });

  it('the second waiter had added a dish: the first bill stays as it was paid', async () => {
    use(amina);
    await pay(order);
    use(bilal);
    await orders.addToOrder(order, [await line('Tea', 3)]);
    await pay(order);
    await online(amina);
    await allAgree();
    expect(report(boss)).toMatchObject({ sales: 10000, food: 5600 });
  });

  it('a sent payment is sent again after a dropped connection: still one, nobody is told', async () => {
    use(amina);
    await pay(order);
    const again = structuredClone(amina.queue);
    await sendUp(amina, connector);
    amina.queue = again;
    await allAgree();
    expect(await count('sales')).toBe(1);
    expect(await count('sale_items')).toBe(2);
    expect(refused(amina)).toEqual([]);
  });

  it('a cancelled order sent again after a dropped connection: nobody is told, the food lost is right', async () => {
    use(amina);
    await orders.cancelOrder(order, true, '');
    const again = structuredClone(amina.queue);
    await sendUp(amina, connector);
    amina.queue = again;
    await allAgree();
    expect(refused(amina)).toEqual([]);
    expect(report(boss)).toMatchObject({ sales: 0, lost: 5600 });
  });

  it('the payment is online but the order still looks open: it can’t be paid again', async () => {
    use(amina);
    await pay(order);
    const [ops] = amina.queue;
    amina.queue = [ops.filter((o) => o.table !== 'orders')];
    await sendUp(amina, connector);
    await online(bilal);
    use(bilal);
    await expect(pay(order)).rejects.toBeInstanceOf(orders.OrderClosedError);
    amina.queue = [ops];
    await allAgree();
    expect(await count('sales')).toBe(1);
  });

  it('one is paid while the owner cancels it as cooked: paid food is not also lost', async () => {
    use(boss);
    await orders.cancelOrder(order, true, '');
    use(amina);
    await pay(order);
    await online(boss);
    await allAgree();
    expect(report(boss)).toMatchObject({ sales: 10000, food: 5600, lost: 0, profit: 4400 });
  });

  it('two waiters add the same dish with no internet: both are on the bill', async () => {
    use(amina);
    await orders.addToOrder(order, [await line('Tea', 1)]);
    use(bilal);
    await orders.addToOrder(order, [await line('Tea', 1)]);
    await allAgree();
    use(amina);
    expect((await items(order)).filter((i) => i.name === 'Tea').reduce((n, i) => n + i.qty, 0)).toBe(4);
    await pay(order);
    await allAgree();
    expect(report(boss).sales).toBe(12000);
  });
});

describe('a whole day on three phones', () => {
  it('every action arrives online, and every phone and the profit agree', async () => {
    // The owner sets up: the rent, a sold out dish, a new dish, a client.
    use(boss);
    await changeCostTypes((types) => types.map((ty) => (ty.id === 'rent' ? { ...ty, price: 300_000 } : ty)));
    await saveDish({ name: 'Hilib', price: 12_000, costPrice: 7_000, category: 'Rice & meat', emoji: '', plate: true });
    const halima = await addCustomer('Halima', '063 1');
    const cost = { qty: null, unitPrice: null, paidTo: 'Xaliimo', note: '', photo: null, day: new Date() };
    await costs.saveCost({ ...cost, type: 'market', amount: 20_000, paidBy: 'cash' });
    await costs.saveCost({ ...cost, type: 'charcoal', amount: 3_000, paidBy: 'owed', qty: 1.5, unitPrice: 2_000 });
    await costs.saveCost({ ...cost, type: 'rent', amount: 300_000, paidBy: 'evc' });
    await costs.saveCost({ ...cost, type: 'other', amount: 999, paidBy: 'cash' });
    await everyoneOnline();

    // Amina: table 1, changed many times before paying in full.
    use(amina);
    await setSoldOut((await dish('Tea')).id, true);
    await setSoldOut((await dish('Tea')).id, false);
    const one = await orders.saveOrder([await line('Tea', 3), await line('Rice', 0.5), await line('Hilib', 1)], '1');
    let [hilib, , tea] = await items(one);
    await orders.addMore(tea, 2); // 5 teas
    await orders.removeFromOrder(tea, 1, 'cooked'); // 4 teas, 1 lost
    await orders.removeFromOrder(hilib, 1, 'changed');
    [hilib] = await items(one);
    await orders.undoRemove(hilib);
    tea = (await items(one)).find((i) => i.name === 'Tea' && !i.removed_at)!;
    await orders.removeFromOrder(tea, 1, 'mistake'); // 3 teas
    await orders.undoRemove((await items(one)).find((i) => i.removed_reason === 'mistake')!); // 4 again
    await pay(one); // 4,000 + 4,000 + 12,000

    // Bilal: a client pays part, one table leaves after the food was made,
    // a walk-in pays right away, and Halima pays some back.
    use(bilal);
    const two = await orders.saveOrder([await line('Rice', 1)], 'blue shirt');
    await pay(two, { customerId: halima, cashGiven: 3_000 }); // owes 5,000
    const three = await orders.saveOrder([await line('Rice', 0.75)], '3');
    await orders.cancelOrder(three, true, 'waited too long'); // lost 3,750
    await saveSale({ ...cash, lines: [await line('Tea', 2)], total: 2_000, cashGiven: 5_000 });
    await recordRepayment(halima, 2_000, 'cash');
    await online(amina, bilal);

    // The owner pays what was owed, fixes one cost and removes a wrong one.
    await everyoneOnline();
    use(boss);
    const owed = await phoneDb.get<{ id: string }>("SELECT id FROM expenses WHERE paid_by = 'owed'");
    await costs.payOwedCost(owed.id, 'cash');
    const market = await phoneDb.get<{ id: string }>("SELECT id FROM expenses WHERE type = 'market'");
    await costs.saveCost({ ...cost, id: market.id, type: 'market', amount: 25_000, paidBy: 'cash' });
    await costs.removeCost((await phoneDb.get<{ id: string }>("SELECT id FROM expenses WHERE type = 'other'")).id);
    await allAgree();

    for (const p of [boss, amina, bilal]) expect(refused(p), p.name).toEqual([]);
    // Sales 20,000 + 8,000 + 2,000. Food: 4 teas 1,200, ½ rice 2,500, 1 hilib
    // 7,000, 1 rice 5,000, 2 teas 600. Lost: 1 tea 300 and ¾ rice 3,750.
    // Costs: charcoal 3,000 (the market is in the dish costs). Rent 10,000 a day.
    expect(report(boss)).toMatchObject({ sales: 30_000, food: 16_300, lost: 4_050, counted: 3_000, share: 10_000, profit: -3_350 });
    // A waiter's phone: cash costs only, without what they were for.
    use(bilal);
    expect(await phoneDb.getAll('SELECT amount, type, paid_to FROM expenses ORDER BY amount')).toEqual([
      { amount: 3_000, type: null, paid_to: null },
      { amount: 25_000, type: null, paid_to: null },
    ]);
    expect(await phoneDb.getAll('SELECT DISTINCT unit_cost FROM sale_items')).toEqual([{ unit_cost: null }]);
    expect(await phoneDb.getAll('SELECT cost_types FROM shops')).toEqual([{ cost_types: null }]);
    expect(await phoneDb.getAll('SELECT SUM(amount) AS owes FROM credit_entries')).toEqual([{ owes: 3_000 }]);
  });

  it('the owner changes the money to dollars, then clears everything', async () => {
    use(amina);
    const open = await orders.saveOrder([await line('Tea', 2)], '7');
    const paid = await orders.saveOrder([await line('Rice', 1)], '8');
    await pay(paid);
    await everyoneOnline();
    use(boss);
    await saveMoneySettings({ country: 'SO', currency: 'USD', extras: ['SOS'], rates: { UGX: 1000, SOS: 26000 }, methods: ['cash', 'evc'], convertFrom: { code: 'UGX', perDollar: { UGX: 1000 } } });
    await allAgree();
    use(amina);
    expect(await phoneDb.getAll('SELECT total FROM sales')).toEqual([{ total: 800 }]);
    await pay(open);
    await allAgree();
    for (const p of [boss, amina, bilal]) expect(refused(p), p.name).toEqual([]);
    expect(report(boss)).toMatchObject({ sales: 1000, food: 560 });
    use(boss);
    await clearDemoData(true);
    await allAgree();
    expect(refused(boss)).toEqual([]);
    expect([await count('sales'), await count('orders'), await count('order_items'), await count('products')]).toEqual([0, 0, 0, 0]);
  });
});

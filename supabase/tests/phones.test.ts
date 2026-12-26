// Two or more phones of one restaurant, some without internet, using the
// app's own code against the real database rules (see phones.ts).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { as, asAdminSql, freshDatabase, id, makeLogin, pool, type Login } from './db';

// PowerSync's web version needs a browser; its common part has all we need.
vi.mock('@powersync/web', () => import('@powersync/common'));
vi.mock('@powersync/react', async () => ({ useQuery: (await import('./phones')).useQueryNow }));
vi.mock('../../src/sync/supabase', async () => ({ supabase: (await import('./phones')).phoneSupabase, POWERSYNC_URL: 'https://ps' }));
let shopIsOn = true; // false: the month ended
vi.mock('../../src/access/access', () => ({ currentAccess: () => ({ kind: shopIsOn ? 'active' : 'ended' }), refreshAccess: async () => true }));
vi.mock('../../src/db/database', async () => {
  const { phoneDb, phoneInHand } = await import('./phones');
  return {
    db: phoneDb,
    LOCAL_SHOP_ID: 'local',
    shopId: () => phoneInHand().storage.get('dukaan.shopId'),
    currentStaffId: () => phoneInHand().staffId,
    markDemoCleared: () => {},
    demoWasCleared: () => true,
    isOtherLogin: () => false, // each phone here keeps its own login
  };
});
// The sample dishes' photos are read with fetch and drawn by a browser.
vi.mock('../../src/lib/foodPhotos', () => ({ foodPhotoById: () => null, foodPhotoData: async () => '', DISH_PHOTO_MOVES: [], REPLACED_PHOTOS: {} }));
globalThis.document = { documentElement: {} } as unknown as Document;
globalThis.localStorage = { getItem: () => null } as unknown as Storage; // each phone brings its own (use)

const { bringDown, makePhone, phoneDb, sendUp, use } = await import('./phones');
const { joinClients } = await import('../../src/customers/customerActions');
const { SupabaseConnector, refusedChanges } = await import('../../src/sync/connector');
const orders = await import('../../src/restaurant/orderActions');
const { itemLabelSql, qtyForMoney } = await import('../../src/lib/units');
const { saveSale } = await import('../../src/sales/saveSale');
const { askToCancel, loadSale, planReturn, refuseToCancel, saveReturn } = await import('../../src/sales/saveReturn');
const { countsSql, creditSql, moneyInSql } = await import('../../src/sales/saleMoney');
const { useNotOnBill } = await import('../../src/restaurant/PayLater');
const { useCosts } = await import('../../src/costs/useCosts');
const costs = await import('../../src/costs/costActions');
const { changeCostTypes, daysInMonth, typeNamed } = await import('../../src/costs/costTypes');
const { addOldDebt, recordRepayment, setOldDebt, addCustomer, deleteCustomer, updateCustomer } = await import('../../src/customers/customerActions');
const { saveMoneySettings, clearDemoData } = await import('../../src/settings/settingsActions');
const { fillRestaurantDemo, removeRestaurantDemo } = await import('../../src/restaurant/demoRestaurant');
const stockActions = await import('../../src/stock/stockActions');
const { addStaff, ensureOnlineOwner, ownerGetsShopId, removeStaff, setStaffPin } = await import('../../src/settings/settingsActions');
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
const items = async (orderId: string) =>
  orders.sameDish(
    await phoneDb.getAll<import('../../src/restaurant/orderActions').OrderLine>('SELECT i.*, p.name FROM order_items i JOIN products p ON p.id = i.product_id WHERE order_id = ? ORDER BY p.name, i.qty', [orderId]),
  );
const cash = { customerId: null, paidBy: 'cash', clientCredit: 0, keepExtra: false, noStock: true } as const;

// Pays an order the way the Sell screen does.
async function pay(orderId: string, how: Partial<Parameters<typeof saveSale>[0]> = {}) {
  await new Promise((r) => setTimeout(r, 3)); // no two people tap in the same thousandth of a second
  const lines = await orders.orderCartLines(orderId);
  const total = lines.reduce((sum, l) => sum + Math.round(l.qty * (l.product.price ?? 0)), 0);
  return saveSale({ ...cash, cashGiven: total, ...how, lines, total, ...orders.orderPayment(orderId, lines) });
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
    expect(report(boss)).toMatchObject({ sales: 10000, profit: 10000 });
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
    expect(report(boss)).toMatchObject({ sales: 10000 });
  });

  it('a dish added just before another phone’s payment arrived: the owner sees it was not paid', async () => {
    use(amina);
    await pay(order);
    use(bilal);
    await orders.addToOrder(order, [await line('Tea', 3)]);
    await sendUp(bilal, connector);
    await online(amina, bilal);
    await allAgree();
    use(boss);
    expect(useNotOnBill(START, END)).toEqual([{ id: order, label: '4', number: 1, missing: 3000 }]);
    expect(report(boss).sales).toBe(10000);
  });

  it('a third of a dear plate, for the money typed, is exactly that money on every phone', async () => {
    use(boss);
    await saveDish({ name: 'Geel', price: 30_000, costPrice: 10_000, category: 'Rice & meat', emoji: '', plate: true });
    await everyoneOnline();
    use(amina);
    const geel = await orders.saveOrder([await line('Geel', qtyForMoney(10_000, 30_000))], '9');
    await everyoneOnline();
    use(bilal);
    await pay(geel);
    await allAgree();
    use(boss);
    expect(orders.orderTotal(await phoneDb.getAll<never>('SELECT * FROM sale_items'))).toBe(10_000);
    expect(report(boss).sales).toBe(10_000);
    expect(useNotOnBill(START, END)).toEqual([]);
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

  it('a cancelled order sent again after a dropped connection: nobody is told, nothing is sold', async () => {
    use(amina);
    await orders.cancelOrder(order, true, '');
    const again = structuredClone(amina.queue);
    await sendUp(amina, connector);
    amina.queue = again;
    await allAgree();
    expect(refused(amina)).toEqual([]);
    expect(report(boss)).toMatchObject({ sales: 0, profit: 0 });
  });

  it('a dish changed for another at the same price while the checkout is open: the old dishes are not sold', async () => {
    use(boss);
    await saveDish({ name: 'Coffee', price: 1000, costPrice: 0, category: 'Drinks', emoji: '', plate: false });
    await everyoneOnline();
    use(amina);
    const shown = await orders.orderCartLines(order);
    use(bilal);
    const [tea] = (await items(order)).filter((i) => i.name === 'Tea');
    await orders.removeFromOrder(tea, 1, 'changed');
    await orders.addToOrder(order, [await line('Coffee', 1)]);
    await online(bilal, amina);
    use(amina);
    const paying = saveSale({ ...cash, cashGiven: 10_000, lines: shown, total: 10_000, ...orders.orderPayment(order, shown) });
    await expect(paying).rejects.toThrow(orders.OrderChangedError);
    await pay(order);
    await allAgree();
    expect(await asAdminSql('select p.name, i.qty::float from sale_items i join products p on p.id = i.product_id where i.sale_id = $1 order by p.name', [order])).toEqual([
      { name: 'Coffee', qty: 1 },
      { name: 'Rice', qty: 1 },
      { name: 'Tea', qty: 1 },
    ]);
  });

  it('paid on one phone, cancelled on another: the payment stays, and it is said in plain words', async () => {
    use(amina);
    await pay(order);
    use(bilal);
    await orders.cancelOrder(order, true, '');
    await sendUp(bilal, connector);
    await online(amina);
    await allAgree();
    expect(report(boss).sales).toBe(10000);
    expect(refused(amina).map((r) => r.message)).toEqual(['Another phone cancelled an order that was paid on this phone. The payment is kept.']);
    expect(refused(bilal)).toEqual([]);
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
    expect(report(boss)).toMatchObject({ sales: 10000, profit: 10000 });
  });

  it('two waiters add the same dish with no internet: both are on the bill', async () => {
    use(amina);
    await orders.addToOrder(order, [await line('Tea', 1)]);
    use(bilal);
    await orders.addToOrder(order, [await line('Tea', 1)]);
    // And both tap + on the same line.
    for (const p of [amina, bilal]) {
      use(p);
      await orders.addMore((await items(order)).find((i) => i.name === 'Tea')!, 1);
    }
    await allAgree();
    use(amina);
    expect((await items(order)).filter((i) => i.name === 'Tea').reduce((n, i) => n + i.qty, 0)).toBe(6);
    await pay(order);
    await allAgree();
    expect(report(boss).sales).toBe(14000);
  });
});

describe('a whole day on three phones', () => {
  it('every action arrives online, and every phone and the profit agree', async () => {
    // The owner sets up: a sold out dish, a new dish, a client, the costs.
    use(boss);
    await saveDish({ name: 'Hilib', price: 12_000, costPrice: 7_000, category: 'Rice & meat', emoji: '', plate: true });
    const halima = await addCustomer('Halima', '063 1');
    const cost = { note: '', day: new Date() };
    await costs.saveCost({ ...cost, type: 'market', amount: 20_000, paidBy: 'cash' });
    await costs.saveCost({ ...cost, type: 'charcoal', amount: 3_000, paidBy: 'owed' }); // as an older version could write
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
    // Sales 20,000 + 8,000 + 2,000. Daily costs: market 25,000, charcoal 3,000.
    // Rent 300,000 this month: each day of it so far carries 1/(days in the month).
    const now = new Date();
    const share = Math.round((300_000 * now.getDate()) / daysInMonth(now));
    expect(report(boss)).toMatchObject({ sales: 30_000, dailyTotal: 28_000, dailyCash: 28_000, dailyMobile: 0, share, profit: 2_000 - share });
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
    expect(report(boss)).toMatchObject({ sales: 1000 });
    use(boss);
    await clearDemoData(true);
    await allAgree();
    expect(refused(boss)).toEqual([]);
    expect([await count('sales'), await count('orders'), await count('order_items'), await count('products')]).toEqual([0, 0, 0, 0]);
  });
});

// Many random days: every action the restaurant screens have, on phones that
// are online only now and then. Whatever the order, the books must add up.
describe('random days on three phones', () => {
  const seeds = Array.from({ length: Number(process.env.SEEDS ?? 6) }, (_, i) => i + Number(process.env.FROM ?? 1));
  it.each(seeds)('day %i adds up', async (seed) => {
    let n = seed * 7919;
    const random = () => (n = (n * 1103515245 + 12345) % 2147483648) / 2147483648;
    const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
    use(boss);
    const clients = [await addCustomer('Halima', ''), await addCustomer('Axmed', '')];
    await everyoneOnline();
    const phones = [boss, amina, bilal];
    const some = async () => line(pick(['Tea', 'Rice']), pick([0.25, 0.5, 1, 2, 1 / 3]));
    for (let step = 0; step < 60; step++) {
      const phone = pick(phones);
      use(phone);
      const open = await phoneDb.getAll<{ id: string }>("SELECT id FROM orders WHERE status = 'open' ORDER BY id");
      const order = pick(open)?.id;
      const lines = order ? await items(order) : [];
      const live = pick(lines.filter((i) => !i.removed_at));
      const off = pick(lines.filter((i) => i.removed_at));
      const act = Math.floor(random() * 12);
      try {
        if (act < 2 || !order) await orders.saveOrder([await some(), await some()], String(step));
        else if (act === 2) await orders.addToOrder(order, [await some()]);
        else if (act === 3 && live) await orders.addMore(live, 1);
        else if (act === 4 && live) await orders.removeFromOrder(live, pick([0.25, 1, live.qty]), pick(orders.REMOVE_REASONS));
        else if (act === 5 && off) await orders.undoRemove(off);
        else if (act === 6 && random() < 0.4) await orders.cancelOrder(order, random() < 0.5, '');
        else if (act === 7 && live) {
          const client = pick([null, ...clients]);
          await pay(order, client ? { customerId: client, cashGiven: pick([0, 1000, 50_000]), keepExtra: random() < 0.5 } : {});
        } else if (act === 8) await recordRepayment(pick(clients), pick([500, 2000]), 'cash');
        else if (act > 8) {
          await sendUp(phone, connector);
          await bringDown(phone);
        }
      } catch (error) {
        if (!(error instanceof orders.OrderClosedError)) throw error;
      }
    }
    await everyoneOnline();
    await everyoneOnline();

    // Every sale is its lines, and the book is what the sales put in it.
    const sales = await asAdminSql<{ id: string; total: number; book_change: number }>('select id, total, book_change from sales where shop_id = $1', [shop]);
    for (const sale of sales) {
      const rows = await asAdminSql<{ id: string; product_id: string; qty: string; unit_price: number }>('select * from sale_items where sale_id = $1', [sale.id]);
      expect(orders.orderTotal(rows.map((r) => ({ ...r, qty: Number(r.qty) }))), 'sale and its lines').toBe(sale.total);
      const [{ sum }] = await asAdminSql<{ sum: string }>('select coalesce(sum(amount), 0) as sum from credit_entries where sale_id = $1', [sale.id]);
      expect(Number(sum), 'sale and the book').toBe(sale.book_change);
    }
    // A paid order has one sale; an open one has none.
    const all = await asAdminSql<{ id: string; status: string; sale_id: string | null }>('select id, status, sale_id from orders where shop_id = $1', [shop]);
    for (const o of all) {
      if (o.status === 'paid') expect(sales.filter((x) => x.id === o.sale_id)).toHaveLength(1);
      if (o.status === 'open') expect(sales.some((x) => x.id === o.id)).toBe(false);
    }
    // Every phone shows the same dishes, and nothing was turned away except
    // changes to an order another phone had closed.
    const shown = [];
    for (const p of phones) {
      use(p);
      shown.push(JSON.stringify(await phoneDb.getAll('SELECT id, qty, removed_reason FROM order_items ORDER BY id')));
      for (const r of refused(p)) expect(r.message).toMatch(/^Another phone (already (saved|closed)|cancelled)/);
    }
    expect(new Set(shown).size).toBe(1);
    const r = report(boss);
    expect(r.sales).toBe(sales.reduce((sum, x) => sum + x.total, 0));
  });
});

describe('costs on two owner phones, across months', () => {
  const lastMonth = () => new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1);

  it('each phone adds a name with no internet: both costs keep their name and kind', async () => {
    const second = makePhone('second', ownerLogin, 'owner', boss.staffId, shop);
    await online(second);
    for (const [phone, name] of [[boss, 'Guard'], [second, 'Internet']] as const) {
      use(phone);
      const type = typeNamed(costs.useCostTypes().types, name, true, (ty) => ty.name);
      await changeCostTypes((now) => [...now, type]);
      await costs.saveCost({ type: type.id, amount: 310_000, paidBy: 'evc', note: '', day: new Date(), monthly: true });
    }
    await online(boss, second);
    await online(boss, second);
    for (const phone of [boss, second]) {
      const r = report(phone);
      expect(r.monthlyPaid.map((l) => l.costType?.name).sort()).toEqual(['Guard', 'Internet']);
      expect(r.dailyTotal).toBe(0);
      expect(refused(phone)).toEqual([]);
    }
  });

  it('last month’s staff pay, paid today: last month’s profit, today’s drawer', async () => {
    use(boss);
    const pay = { type: 'staff', amount: 600_000, paidBy: 'cash', note: '', monthly: true };
    await costs.saveCost({ ...pay, day: lastMonth() });
    await everyoneOnline();
    const left = async () => {
      const row = await phoneDb.get<{ id: string; at: string; month: string }>(
        "SELECT id, date(COALESCE(paid_at, created_at), 'localtime') AS at, strftime('%m', created_at, 'localtime') AS month FROM expenses");
      return row;
    };
    const today = (await phoneDb.get<{ d: string }>("SELECT date('now', 'localtime') AS d")).d;
    for (const phone of [amina, boss]) {
      use(phone);
      expect(await left()).toMatchObject({ at: today, month: String(lastMonth().getMonth() + 1).padStart(2, '0') });
    }
    // Moved to this month after all: the money still left today.
    await costs.saveCost({ ...pay, id: (await left()).id, day: new Date() });
    expect((await left()).at).toBe(today);
    await everyoneOnline();
    expect(refused(boss)).toEqual([]);
  });

  it('a new amount on an old cost: "4 × 12,000" goes, the seller stays', async () => {
    use(boss);
    await phoneDb.execute(
      "INSERT INTO expenses (id, shop_id, type, amount, qty, unit_price, paid_to, paid_by, created_at) VALUES (uuid(), ?, 'market', 48000, 4, 12000, 'Xaliimo', 'cash', datetime('now'))", [shop]);
    const { id } = await phoneDb.get<{ id: string }>('SELECT id FROM expenses');
    const change = { id, type: 'market', paidBy: 'cash', day: new Date() };
    await costs.saveCost({ ...change, amount: 48_000, note: 'meat' });
    expect(await phoneDb.get('SELECT qty, unit_price FROM expenses')).toEqual({ qty: 4, unit_price: 12_000 });
    await costs.saveCost({ ...change, amount: 50_000, note: 'meat' });
    expect(await phoneDb.get('SELECT amount, qty, unit_price, paid_to FROM expenses')).toEqual({ amount: 50_000, qty: null, unit_price: null, paid_to: 'Xaliimo' });
  });
});

describe('the rest of the restaurant', () => {
  it('changes made just before the month ended wait on the phone, and go up once the shop is on again', async () => {
    use(amina);
    const order = await orders.saveOrder([await line('Tea', 2)], '4');
    await everyoneOnline();
    use(amina);
    await orders.cancelOrder(order, true, '');
    use(boss);
    await saveDish({ was: await dish('Tea'), name: 'Tea', price: 1500, costPrice: 300, category: '', emoji: '', plate: false });
    const paidUntil = (when: string) => asAdminSql(`update shop_access set paid_until = now() ${when} where shop_id = $1`, [shop]);
    await paidUntil("- interval '30 days'");
    shopIsOn = false;
    try {
      for (const p of [amina, boss]) await expect(sendUp(p, connector)).rejects.toThrow(/stays on the phone/);
    } finally {
      shopIsOn = true;
    }
    await paidUntil("+ interval '30 days'");
    await allAgree();
    expect(await asAdminSql('select status from orders where id = $1', [order])).toEqual([{ status: 'cancelled' }]);
    expect(await asAdminSql("select price from products where shop_id = $1 and name = 'Tea'", [shop])).toEqual([{ price: 1500 }]);
    expect(refused(amina).concat(refused(boss))).toEqual([]);
  });

  it('very small debts and costs stay right when the money changes to dollars', async () => {
    use(boss);
    const client = await addCustomer('Cali', '');
    await recordRepayment(client, 5, 'cash');
    await everyoneOnline();
    use(boss);
    await saveMoneySettings({ country: 'UG', currency: 'USD', extras: [], rates: {}, methods: ['cash'], convertFrom: { code: 'UGX', perDollar: { UGX: 3700 } } });
    await allAgree();
    expect(await asAdminSql('select amount from credit_entries where shop_id = $1', [shop])).toEqual([{ amount: -1 }]);
    expect(refused(boss)).toEqual([]);
  });

  it('old debts from the paper book reach every phone, and are fixed without editing the book', async () => {
    use(boss);
    await addOldDebt({ name: 'Faadumo', phone: '0700 111222' }, 45_000);
    const { id } = await phoneDb.get<{ id: string }>("SELECT id FROM customers WHERE name = 'Faadumo'");
    await addOldDebt({ id }, 5_000);
    await setOldDebt(id, 40_000); // written too high
    await setOldDebt(id, 40_000); // the same again: nothing new
    await allAgree();
    expect(await asAdminSql('select amount, paid_by, sale_id from credit_entries where shop_id = $1 order by amount', [shop])).toEqual([
      { amount: -10_000, paid_by: 'olddebt', sale_id: null },
      { amount: 5_000, paid_by: 'olddebt', sale_id: null },
      { amount: 45_000, paid_by: 'olddebt', sale_id: null },
    ]);
    expect(refused(boss)).toEqual([]);
  });

  it('sample data goes online and comes out again, and the real rows stay', async () => {
    use(amina);
    const order = await orders.saveOrder([await line('Tea', 1)], 'real');
    await pay(order);
    await everyoneOnline();
    use(boss);
    await fillRestaurantDemo();
    await allAgree();
    expect(refused(boss)).toEqual([]);
    expect(await count('sales')).toBeGreaterThan(300);
    // A waiter sells a sample dish to a sample client meanwhile.
    use(bilal);
    const halima = await phoneDb.get<{ id: string }>("SELECT id FROM customers WHERE name LIKE 'Xaliimo%'");
    const real = await orders.saveOrder([await line('Bariis', 1)], '2');
    await pay(real, { customerId: halima.id, cashGiven: 0 });
    use(boss);
    await removeRestaurantDemo();
    await online(bilal);
    await allAgree();
    expect(refused(boss)).toEqual([]);
    expect(refused(bilal)).toEqual([]);
    expect(await count('sales')).toBe(2);
    expect(await count('credit_entries')).toBe(1);
  });

  it('a worker who is removed: their name stays, their phone can’t write any more', async () => {
    use(amina);
    await pay(await orders.saveOrder([await line('Tea', 1)], '1'));
    await everyoneOnline();
    use(boss);
    await addStaff('Cabdi', 'cashier', '');
    await removeStaff(amina.staffId);
    await online(boss);
    use(amina);
    await orders.saveOrder([await line('Tea', 1)], '2');
    await sendUp(amina, connector);
    await online(boss);
    expect(await count('orders')).toBe(1);
    use(boss);
    expect(await phoneDb.getAll('SELECT st.name FROM sales s JOIN staff st ON st.id = s.staff_id')).toEqual([{ name: 'W0' }]);
    expect(refused(boss)).toEqual([]);
  });
});

describe('a normal shop on three phones', () => {
  const stock = () => phoneDb.getAll('SELECT product_id, round(sum(qty_change), 3) AS n FROM stock_moves GROUP BY product_id ORDER BY product_id');
  const book = () => phoneDb.getAll('SELECT customer_id, sum(amount) AS n FROM credit_entries GROUP BY customer_id ORDER BY customer_id');

  it.each([1, 7])('the owner deletes a client while a cashier with no internet sells to them (%i products): the sale is kept', async (n) => {
    use(boss);
    const client = await addCustomer('Hodan', '0634185520');
    await everyoneOnline();
    use(amina);
    const lines = [await line('Tea', n), ...(n > 1 ? [await line('Rice', 0.5)] : [])];
    const total = lines.reduce((sum, l) => sum + l.qty * l.product.price!, 0);
    await saveSale({ ...cash, noStock: false, customerId: client, cashGiven: 400, lines, total });
    await recordRepayment(client, 100, 'cash');
    use(boss);
    expect(await deleteCustomer(client)).toBe(true); // nothing in their history here yet
    await online(boss);
    await allAgree();
    for (const p of [boss, amina, bilal]) {
      expect(refused(p), p.name).toEqual([]);
      expect(await phoneDb.getAll('SELECT total, customer_id FROM sales')).toEqual([{ total, customer_id: client }]);
      expect(await book()).toEqual([{ customer_id: client, n: total - 500 }]);
      expect(await phoneDb.get('SELECT name, phone FROM customers')).toEqual({ name: 'Hodan', phone: '0634185520' });
    }
  });

  describe('one client added on two phones with no internet', () => {
    const shown = () => phoneDb.getAll('SELECT name, phone FROM customers WHERE joined_to IS NULL ORDER BY name');
    const onCredit = async (client: string, n: number) => saveSale({ ...cash, noStock: false, customerId: client, cashGiven: 0, lines: [await line('Tea', n)], total: n * 1000 });
    let first: string, second: string;
    beforeEach(async () => {
      use(amina);
      first = await addCustomer('Hodan', '');
      await onCredit(first, 3);
      use(bilal);
      second = await addCustomer('hodan', '0634185520');
      await onCredit(second, 2);
      await everyoneOnline();
    });
    const isOne = async (client: string, owes: number, sales: number) => {
      await everyoneOnline();
      await allAgree();
      for (const p of [boss, amina, bilal]) {
        use(p);
        expect(refused(p), p.name).toEqual([]);
        expect(await shown(), p.name).toHaveLength(1);
        expect(await book(), p.name).toEqual([{ customer_id: client, n: owes }]);
        expect(await phoneDb.getAll('SELECT customer_id, count(*) AS n FROM sales GROUP BY customer_id'), p.name).toEqual([{ customer_id: client, n: sales }]);
      }
    };

    it('the owner joins them, also what was sold and paid with no internet meanwhile', async () => {
      use(bilal); // has not heard of the join, and sells more and takes a payment
      await onCredit(second, 1);
      await recordRepayment(second, 500, 'cash');
      use(boss);
      await joinClients(second, first);
      expect(await book()).toEqual([{ customer_id: first, n: 5000 }]);
      await online(boss);
      await isOne(first, 5500, 3);
      expect(await shown()).toEqual([{ name: 'Hodan', phone: '0634185520' }]);
      // Sent before the join, and not on the owner's phone yet.
      use(bilal);
      await recordRepayment(first, 500, 'cash');
      await online(bilal);
      await isOne(first, 5000, 3);
    });

    it('a payment that went online just before the join is not left behind', async () => {
      use(bilal);
      await recordRepayment(second, 700, 'cash');
      await sendUp(bilal, connector);
      use(boss);
      await joinClients(second, first);
      await isOne(first, 4300, 2);
    });

    it('two owner phones join them the other way round: still one client', async () => {
      const tablet = makePhone('tablet', ownerLogin, 'owner', boss.staffId, shop);
      await online(tablet);
      use(boss);
      await joinClients(second, first);
      use(tablet);
      await joinClients(first, second);
      await online(boss, tablet);
      await online(boss, tablet);
      await isOne(first, 5000, 2);
      use(tablet);
      expect(await shown()).toHaveLength(1);
    });

    it('three of them, joined one after the other', async () => {
      use(boss);
      const third = await addCustomer('Hodan', '');
      await onCredit(third, 1);
      await joinClients(second, first);
      await joinClients(first, third);
      use(bilal);
      await recordRepayment(second, 1000, 'cash');
      await online(boss);
      await isOne(third, 5000, 3);
    });

    it('a worker can’t join clients, also not when adding one', async () => {
      use(amina);
      await phoneDb.execute('UPDATE customers SET joined_to = ? WHERE id = ?', [first, second]);
      await phoneDb.execute('INSERT INTO customers (id, shop_id, name, joined_to) VALUES (?, ?, ?, ?)', [id(), shop, 'Third', first]);
      await everyoneOnline();
      use(boss);
      expect(await shown()).toHaveLength(3);
    });
  });

  it('before the SQL for joining clients is run: a sale still brings its deleted client back', async () => {
    await asAdminSql('alter table customers rename column joined_to to not_there_yet', []);
    await asAdminSql('alter table customers disable trigger user', []);
    await asAdminSql('alter table sales disable trigger sales_joined_client', []);
    await asAdminSql('alter table credit_entries disable trigger credit_entries_joined_client', []);
    try {
      use(boss);
      const client = await addCustomer('Hodan', '');
      await everyoneOnline();
      use(amina);
      await saveSale({ ...cash, noStock: false, customerId: client, cashGiven: 0, lines: [await line('Tea', 2)], total: 2000 });
      use(boss);
      expect(await deleteCustomer(client)).toBe(true);
      await online(boss);
      await sendUp(amina, connector);
      use(amina);
      expect(refused(amina)).toEqual([]);
      expect(await asAdminSql('select customer_id, amount from credit_entries where customer_id = $1', [client])).toHaveLength(1);
    } finally {
      await asAdminSql('alter table customers rename column not_there_yet to joined_to', []);
      await asAdminSql('alter table customers enable trigger user', []);
      await asAdminSql('alter table sales enable trigger sales_joined_client', []);
      await asAdminSql('alter table credit_entries enable trigger credit_entries_joined_client', []);
    }
  });

  it('the owner deletes a client another phone just took a payment from: the payment stays', async () => {
    use(boss);
    const client = await addCustomer('Hodan', '');
    await everyoneOnline();
    use(amina);
    await recordRepayment(client, 100, 'cash');
    await online(amina);
    use(boss);
    expect(await deleteCustomer(client)).toBe(true);
    await everyoneOnline();
    await allAgree();
    use(boss);
    expect(await book()).toEqual([{ customer_id: client, n: -100 }]);
    expect(refused(boss)).toEqual([]);
  });

  it.each([1, 2, 3])('random selling, restocking, counting and paying back (%i): stock and book agree everywhere', async (seed) => {
    let s = seed * 7919;
    const rnd = (n: number) => (s = (s * 1103515245 + 12345) % 2147483648) % n;
    use(boss);
    const clients = [await addCustomer('Ali', ''), await addCustomer('Sahra', '0700')];
    await everyoneOnline();
    let sold = 0;
    for (let i = 0; i < 60; i++) {
      const phone = [boss, amina, bilal][rnd(3)];
      use(phone);
      const what = rnd(10);
      const name = ['Tea', 'Rice'][rnd(2)];
      const client = clients[rnd(2)];
      if (what < 5) {
        const l = await line(name, name === 'Tea' ? 1 + rnd(4) : 0.25 * (1 + rnd(6)));
        const total = Math.round(l.qty * l.product.price!);
        const { balance } = await phoneDb.get<{ balance: number }>('SELECT COALESCE(SUM(amount), 0) AS balance FROM credit_entries WHERE customer_id = ?', [client]);
        const who = rnd(2) ? client : null;
        const clientCredit = who ? Math.min(Math.max(0, -balance), total) : 0;
        await saveSale({ ...cash, noStock: false, customerId: who, clientCredit, keepExtra: !!who && !!rnd(2), cashGiven: who ? rnd(12) * 1000 : total, lines: [l], total });
        sold += total;
      } else if (what === 5) await recordRepayment(client, 500 * (1 + rnd(5)), 'momo');
      else if (what === 6) await stockActions.addStockMove((await dish(name)).id, 10 + rnd(20), 'restock');
      else if (what === 7) await stockActions.setCountedStock((await dish(name)).id, rnd(30), name === 'Tea');
      else if (what === 8 && phone === boss) await updateCustomer(client, `Client ${i}`, '0711');
      else await online(phone);
    }
    await allAgree();
    const seen: unknown[] = [];
    for (const p of [boss, amina, bilal]) {
      expect(refused(p), p.name).toEqual([]);
      seen.push([await stock(), await book(), await phoneDb.getAll('SELECT id, name FROM customers ORDER BY id')]);
      expect(await phoneDb.get('SELECT COALESCE(SUM(total), 0) AS n FROM sales')).toEqual({ n: sold });
    }
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
    // Every sale took exactly its goods out of stock, and its unpaid part is in the book.
    use(boss);
    const { a, b } = await phoneDb.get<{ a: number; b: number }>("SELECT (SELECT COALESCE(sum(qty), 0) FROM sale_items) AS a, (SELECT COALESCE(-sum(qty_change), 0) FROM stock_moves WHERE reason = 'sale') AS b");
    expect(b).toBeCloseTo(a, 3);
    expect(await phoneDb.get('SELECT (SELECT COALESCE(sum(book_change), 0) FROM sales) - (SELECT COALESCE(sum(amount), 0) FROM credit_entries WHERE sale_id IS NOT NULL) AS off')).toEqual({ off: 0 });
  });

  it('a new price arrives while the owner fixes the name: the new price stays', async () => {
    use(boss);
    const tea = await dish('Tea'); // the form opens
    await asAdminSql('update products set price = 1500 where id = $1', [tea.id]);
    await online(boss);
    use(boss);
    await stockActions.updateProduct(tea, { name: 'Shaah', unit: 'piece', price: 1000, costPrice: 300, category: 'Drinks', emoji: '☕', photo: null, barcode: '', lowStockAt: 5 }, true);
    const rice = await dish('Rice');
    await phoneDb.execute('UPDATE products SET price = 9000 WHERE id = ?', [rice.id]);
    await saveDish({ was: rice, name: 'Bariis', price: 8000, costPrice: 5000, category: 'Rice & meat', emoji: '', plate: true });
    await online(boss);
    expect(await phoneDb.getAll('SELECT name, price, cost_price FROM products ORDER BY price')).toEqual([
      { name: 'Shaah', price: 1500, cost_price: 300 },
      { name: 'Bariis', price: 9000, cost_price: 5000 },
    ]);
  });

  it('half a kilo sold, then the product is sold by the piece: old sales still say 0.5', async () => {
    use(boss);
    const l = await line('Rice', 0.5);
    await saveSale({ ...cash, cashGiven: 4000, lines: [l], total: 4000 });
    const label = async () => (await phoneDb.get<{ x: string }>(`SELECT ${itemLabelSql()} AS x FROM sale_items i JOIN products p ON p.id = i.product_id`)).x;
    expect(await label()).toBe('½ kg Rice');
    await phoneDb.execute("UPDATE products SET unit = 'piece' WHERE id = ?", [l.product.id]);
    expect(await label()).toBe('0.5× Rice');
  });

  it('a shop whose Owner row never came online gets one, only one, and it can have a PIN', async () => {
    await asAdminSql('delete from staff where id = $1', [boss.staffId]);
    const second = makePhone('second', ownerLogin, 'owner', '', shop);
    await online(boss, second);
    for (const p of [boss, second]) {
      use(p);
      await ensureOnlineOwner();
      await ensureOnlineOwner();
    }
    await online(boss, second);
    use(second);
    await setStaffPin(shop, '1234');
    await online(second);
    await online(boss);
    for (const p of [boss, second]) {
      expect(refused(p)).toEqual([]);
      expect(await phoneDb.getAll("SELECT id, name, pin_hash IS NOT NULL AS pin FROM staff WHERE role = 'owner'")).toEqual([{ id: shop, name: 'Owner', pin: 1 }]);
    }
  });

  it('the phone the shop was made on comes later than a second one: still one Owner', async () => {
    await asAdminSql('delete from staff where id = $1', [boss.staffId]);
    const first = makePhone('first', ownerLogin, 'owner', '', shop);
    first.storage.set('dukaan.shopId', 'local');
    use(first);
    await phoneDb.execute("INSERT INTO staff (id, shop_id, name, role, created_at) VALUES (?, 'local', 'Owner', 'owner', datetime('now'))", [id()]);
    await ownerGetsShopId(shop);
    first.storage.set('dukaan.shopId', shop);
    await online(boss);
    use(boss);
    await ensureOnlineOwner();
    await online(boss);
    await online(first);
    await online(boss);
    for (const p of [boss, first]) {
      expect(refused(p)).toEqual([]);
      expect(await phoneDb.getAll("SELECT id FROM staff WHERE role = 'owner'")).toEqual([{ id: shop }]);
    }
  });
});

describe('the owner changes the money while another phone has no internet', () => {
  const toDollars = { country: 'SO', currency: 'USD', extras: ['SOS'], methods: ['cash', 'evc'] };
  const atRate = { ...toDollars, rates: { UGX: 3700, SOS: 26000 }, convertFrom: { code: 'UGX', perDollar: { UGX: 3700 } } };
  const keep = { ...toDollars, rates: { SOS: 26000 } };

  // The same work, sent before the owner's change (which then changes it) or
  // after it (the phone had no internet): both must end up the same.
  async function work(client: string) {
    const lines = [await line('Tea', 3), await line('Rice', 0.5)];
    await saveSale({ ...cash, noStock: false, customerId: client, cashGiven: 2000, lines, total: 7000 });
    await recordRepayment(client, 10, 'cash'); // less than half a cent
    await saveSale({ ...cash, cashGiven: 7400, lines, total: 7000, paidCurrency: 'KES', paidAmount: 258, paidRate: 0.035 });
    await saveSale({ ...cash, cashGiven: 3000, mobileBy: 'momo', mobileAmount: 4100, lines, total: 7000 });
    const order = await orders.saveOrder([await line('Rice', 1)], '4');
    await pay(await orders.saveOrder([await line('Tea', 2)], '5'));
    return order;
  }
  const amounts = async () => [
    await asAdminSql('select total, cash_given, change_given, book_change, mobile_by, mobile_amount, round(paid_rate::numeric, 6) as rate from sales where shop_id = $1 order by total, cash_given', [shop]),
    await asAdminSql('select qty, unit_price, unit_cost from sale_items where shop_id = $1 order by 1, 2, 3', [shop]),
    await asAdminSql('select amount from credit_entries where shop_id = $1 order by 1', [shop]),
    await asAdminSql('select qty, unit_price from order_items where shop_id = $1 order by 1, 2', [shop]),
  ];

  it.each([['at the rate', atRate], ['keeping the numbers', keep]])('%s: late work ends up like work sent in time', async (_how, money) => {
    use(boss);
    const client = await addCustomer('Ali', '');
    await everyoneOnline();
    use(amina);
    const order = await work(client);
    const late = amina.queue.splice(0);
    amina.sqlite.exec('CREATE TABLE kept AS SELECT * FROM ps_crud; DELETE FROM ps_crud');
    use(boss);
    await saveMoneySettings(money);
    await online(boss);
    amina.queue.push(...late);
    amina.sqlite.exec('INSERT INTO ps_crud SELECT * FROM kept');
    await allAgree();
    for (const p of [boss, amina, bilal]) expect(refused(p), p.name).toEqual([]);
    const lateAmounts = await amounts();
    use(amina);
    await pay(order); // the order taken in the old money is paid in the new one
    await allAgree();
    expect(refused(amina)).toEqual([]);

    // The same in a shop where everything was sent in time.
    await asAdminSql('delete from order_items where shop_id = $1', [shop]);
    for (const t of ['orders', 'credit_entries', 'sale_items', 'sales', 'stock_moves']) await asAdminSql(`delete from ${t} where shop_id = $1`, [shop]);
    await asAdminSql("update shops set currency = 'UGX', rates = null where id = $1", [shop]);
    await asAdminSql("update products set price = case name when 'Tea' then 1000 else 8000 end, cost_price = case name when 'Tea' then 300 else 5000 end where shop_id = $1", [shop]);
    await bringDown(amina);
    use(amina);
    await work(client);
    await everyoneOnline();
    await everyoneOnline();
    use(boss);
    await saveMoneySettings(money);
    await online(boss);
    expect(lateAmounts).toEqual(await amounts());
  });

  it('the owner’s own offline sale, then the change, then a sale in dollars: each is right', async () => {
    use(boss);
    await saveSale({ ...cash, cashGiven: 8000, lines: [await line('Rice', 1)], total: 8000 });
    await saveMoneySettings(keep);
    await saveSale({ ...cash, cashGiven: 500, lines: [{ ...(await line('Tea', 1)) }], total: 500 });
    await allAgree();
    expect(await asAdminSql('select total from sales where shop_id = $1 order by 1', [shop])).toEqual([{ total: 500 }, { total: 800000 }]);
  });
});

describe('a shop cancels a sale or takes items back', () => {
  const stock = async (name: string) =>
    (await phoneDb.get<{ n: number }>('SELECT COALESCE(SUM(qty_change), 0) AS n FROM stock_moves WHERE product_id = (SELECT id FROM products WHERE name = ?)', [name])).n;
  const day = () =>
    phoneDb.get<{ sales: number; money: number; profit: number; credit: number; count: number }>(
      `SELECT COALESCE(SUM(total), 0) AS sales, COALESCE(SUM(total - book_change), 0) AS money,
              (SELECT COALESCE(SUM(qty * (unit_price - unit_cost)), 0) FROM sale_items) AS profit,
              COALESCE(SUM(${creditSql()}), 0) AS credit, COALESCE(SUM(${countsSql()}), 0) AS count FROM sales s`,
      [END],
    );
  const balance = async (client: string) =>
    (await phoneDb.get<{ n: number }>('SELECT COALESCE(SUM(amount), 0) AS n FROM credit_entries WHERE customer_id = ?', [client])).n;
  const sell = async (lines: [string, number][], how: Partial<Parameters<typeof saveSale>[0]> = {}) => {
    const cart = await Promise.all(lines.map(([name, qty]) => line(name, qty)));
    const total = cart.reduce((sum, l) => sum + Math.round(l.qty * l.product.price!), 0);
    return (await saveSale({ ...cash, noStock: false, cashGiven: total, ...how, lines: cart, total })).saleId;
  };
  // Takes items back as the screen does. `back`: product name → how many (empty: everything left).
  async function takeBack(saleId: string, back: Record<string, number> | null = null, how: Partial<Parameters<typeof saveReturn>[0]> = {}) {
    const d = (await loadSale(saleId))!;
    const picked = Object.fromEntries(d.lines.map((l) => [l.id, back ? (back[l.product.name!] ?? 0) : l.left]));
    return saveReturn({ saleId, picked, reason: 'mistake', keep: false, paidBy: 'cash', expected: planReturn(d, picked, how.keep ?? false), ...how });
  }

  it('the whole sale: stock, money, profit and the count are as if it was never made, on every phone', async () => {
    use(amina);
    const sale = await sell([['Tea', 3], ['Rice', 0.5]]);
    await everyoneOnline();
    use(boss);
    await takeBack(sale);
    await allAgree();
    for (const p of [boss, bilal]) {
      use(p);
      expect(await stock('Tea')).toBe(0);
      expect(await stock('Rice')).toBe(0);
      expect(await day()).toMatchObject({ sales: 0, money: 0, credit: 0, count: 0 });
    }
    use(boss);
    expect((await day()).profit).toBe(0);
    await expect(takeBack(sale)).rejects.toThrow(); // nothing left to take back
    // The cancelled sale is on the worker who made it, done by the owner.
    const row = await phoneDb.get<{ staff_id: string; returned_by: string }>('SELECT staff_id, returned_by FROM sales WHERE returns_sale_id = ?', [sale]);
    expect(row).toEqual({ staff_id: amina.staffId, returned_by: boss.staffId });
  });

  it('a client who paid part: the credit comes off first, then money; the rest of the sale stays', async () => {
    use(boss);
    const client = await addCustomer('Sarah', '');
    const sale = await sell([['Tea', 5], ['Rice', 1]], { customerId: client, paidBy: 'momo', cashGiven: 10000 }); // 13,000, owes 3,000
    expect(await balance(client)).toBe(3000);
    const done = await takeBack(sale, { Tea: 5 }, { paidBy: 'momo', reason: 'returned' });
    expect(done).toMatchObject({ offBook: 3000, giveBack: 2000, kept: 0 });
    expect(await balance(client)).toBe(0);
    expect(await day()).toMatchObject({ sales: 8000, money: 8000, credit: 0, count: 1, profit: 3000 });
    // The rest later, left with the shop for next time.
    const rest = await takeBack(sale, null, { keep: true });
    expect(rest).toMatchObject({ value: 8000, giveBack: 0, kept: 8000, all: true });
    expect(await balance(client)).toBe(-8000);
    expect(await day()).toMatchObject({ sales: 0, money: 8000, credit: 0, count: 0, profit: 0 });
    await allAgree();
  });

  it('paid by mobile money and cash together: each is counted, and goes back, its own way', async () => {
    const byWay = async () =>
      Object.fromEntries(
        (await phoneDb.getAll<{ paid_by: string; amount: number }>(`SELECT paid_by, SUM(amount) AS amount FROM (${moneyInSql('1 = 1')}) GROUP BY paid_by`)).map((r) => [r.paid_by, r.amount]),
      );
    const both = { mobileBy: 'momo', mobileAmount: 8000 } as const;
    use(amina);
    const sale = await sell([['Tea', 5], ['Rice', 1]], { ...both, cashGiven: 6000 }); // 13,000: change 1,000
    await everyoneOnline();
    expect(await asAdminSql('select paid_by, cash_given, change_given, mobile_by, mobile_amount from sales where id = $1', [sale])).toEqual([
      { paid_by: 'cash', cash_given: 6000, change_given: 1000, mobile_by: 'momo', mobile_amount: 8000 },
    ]);
    use(boss);
    expect(await byWay()).toEqual({ cash: 5000, momo: 8000 });
    // Some items: cash first. Then the rest: what is left of each.
    expect((await takeBack(sale, { Tea: 2 }, { asPaid: true })).ways).toEqual({ mobile: 0, cash: 2000 });
    expect(await byWay()).toEqual({ cash: 3000, momo: 8000 });
    expect((await takeBack(sale, null, { asPaid: true })).ways).toEqual({ mobile: 8000, cash: 3000 });
    expect(await byWay()).toEqual({ cash: 0, momo: 0 });

    // A client who pays both ways and still not all, then cancels it all in cash.
    const client = await addCustomer('Sarah', '');
    const part = await sell([['Tea', 5], ['Rice', 1]], { ...both, customerId: client, cashGiven: 3000 });
    expect(await balance(client)).toBe(2000);
    expect(await byWay()).toEqual({ cash: 3000, momo: 8000 });
    expect(await takeBack(part)).toMatchObject({ offBook: 2000, giveBack: 11000 });
    expect(await balance(client)).toBe(0);
    expect(await byWay()).toEqual({ cash: -8000, momo: 8000 });

    // Only the phone part is left to give back: one row, all by phone.
    const last = await sell([['Tea', 5], ['Rice', 1]], { ...both, cashGiven: 5000 });
    await takeBack(last, { Tea: 5 }, { asPaid: true });
    const { id: row } = await takeBack(last, null, { asPaid: true });
    expect(await phoneDb.get('SELECT paid_by, mobile_by, mobile_amount FROM sales WHERE id = ?', [row])).toEqual({ paid_by: 'momo', mobile_by: null, mobile_amount: null });
    expect(await byWay()).toEqual({ cash: -8000, momo: 8000 });
    await allAgree();
    for (const p of [boss, amina, bilal]) expect(refused(p), p.name).toEqual([]);
  });

  it('broken: not back in stock, and what it cost is lost', async () => {
    use(boss);
    const sale = await sell([['Tea', 2]]);
    await takeBack(sale, { Tea: 1 }, { reason: 'broken' });
    expect(await stock('Tea')).toBe(-2);
    expect(await day()).toMatchObject({ sales: 1000, money: 1000, profit: 700 - 300 });
    await allAgree();
  });

  it('two owner phones with no internet both cancel it: taken back once', async () => {
    use(boss);
    const sale = await sell([['Tea', 4]]);
    await everyoneOnline();
    const tablet = makePhone('tablet', ownerLogin, 'owner', boss.staffId, shop);
    await online(tablet);
    use(boss);
    await takeBack(sale, { Tea: 1 });
    await new Promise((r) => setTimeout(r, 3));
    use(tablet);
    await takeBack(sale);
    await online(boss, tablet);
    await online(boss);
    for (const p of [boss, tablet]) {
      use(p);
      expect(await day()).toMatchObject({ sales: 3000, money: 3000, count: 1 });
      expect(await stock('Tea')).toBe(-3);
    }
    use(tablet);
    expect(refusedChanges().map((r) => r.message).join()).toMatch(/already cancelled this sale/);
  });

  it('two phones with no internet count the same shelf: what is missing is taken off once', async () => {
    use(boss);
    const tea = (await dish('Tea')).id;
    await stockActions.addStockMove(tea, 10, 'restock');
    await everyoneOnline();
    // Two pieces are missing. The owner counts 8, then a worker sells one and counts 7.
    use(boss);
    await stockActions.setCountedStock(tea, 8, true);
    use(amina);
    await sell([['Tea', 1]]);
    await stockActions.setCountedStock(tea, 7, true);
    await everyoneOnline();
    await everyoneOnline();
    for (const p of [boss, amina, bilal]) {
      use(p);
      expect(await stock('Tea'), p.name).toBe(7);
      expect(refused(p), p.name).toEqual([]);
    }

    // The next counts are new ones. Another number than the other phone: told.
    use(boss);
    await stockActions.setCountedStock(tea, 6, true);
    use(amina);
    await stockActions.setCountedStock(tea, 5, true);
    await everyoneOnline();
    await everyoneOnline();
    use(boss);
    expect(await stock('Tea')).toBe(6);
    expect(refused(boss)).toEqual([]);
    use(amina);
    expect(refusedChanges().map((r) => r.message).join()).toMatch(/already counted Tea/);
    await stockActions.setCountedStock(tea, 5, true);
    await everyoneOnline();
    await everyoneOnline();
    use(boss);
    expect(await stock('Tea')).toBe(5);
  });

  it('two owner phones with no internet change the same old debt: it is changed once, and the other phone is told', async () => {
    use(boss);
    await addOldDebt({ name: 'Faadumo', phone: '' }, 20_000);
    const { id } = await phoneDb.get<{ id: string }>("SELECT id FROM customers WHERE name = 'Faadumo'");
    const none = await addCustomer('Cabdi', '');
    const tablet = makePhone('tablet', ownerLogin, 'owner', boss.staffId, shop);
    await online(boss, tablet);
    for (const p of [boss, tablet]) {
      use(p);
      await setOldDebt(id, 12_000);
      await setOldDebt(none, p === boss ? 7_000 : 9_000); // its first old debt, not the same on both
    }
    await online(boss, tablet);
    await online(boss);
    for (const p of [boss, tablet]) {
      use(p);
      expect(await balance(id), p.name).toBe(12_000);
      expect(await balance(none), p.name).toBe(7_000);
    }
    expect(refused(boss)).toEqual([]);
    use(tablet);
    // Only where the amounts were different.
    expect(refusedChanges().map((r) => r.message)).toEqual([expect.stringMatching(/already changed the old debt of Cabdi/)]);
    await setOldDebt(none, 9_000);
    await online(tablet, boss);
    use(boss);
    expect(await balance(none)).toBe(9_000);
  });

  it('two owner phones take one sale back, one of them in two parts: never more comes back than was sold', async () => {
    use(boss);
    const client = await addCustomer('Ali', '');
    const sale = await sell([['Tea', 4], ['Rice', 1]], { customerId: client, cashGiven: 0 });
    const tablet = makePhone('tablet', ownerLogin, 'owner', boss.staffId, shop);
    await online(boss, tablet);
    use(tablet);
    await takeBack(sale); // all of it
    use(boss);
    for (const part of [{ Tea: 1 }, { Tea: 2 }, { Rice: 1 }] as Record<string, number>[]) {
      await new Promise((r) => setTimeout(r, 3));
      await takeBack(sale, part);
    }
    await online(tablet, boss);
    await online(tablet);
    for (const p of [boss, tablet]) {
      use(p);
      expect(await stock('Tea'), p.name).toBe(0);
      expect(await stock('Rice'), p.name).toBe(0);
      expect(await balance(client), p.name).toBe(0);
      expect(await day()).toMatchObject({ sales: 0, money: 0, credit: 0, count: 0 });
    }
    expect(refused(boss)).toHaveLength(1);
    // A later sale, taken back in two parts, is not in the way.
    const next = await sell([['Tea', 4]]);
    await takeBack(next, { Tea: 1 });
    await takeBack(next, { Tea: 1 });
    await online(boss);
    expect(await stock('Tea')).toBe(-2);
  });

  it.each([1, 2, 3, 4])('random days with sales taken back, on four phones that are often offline (%i): goods, money and book still fit', async (seed) => {
    let s = seed * 104729;
    const rnd = (n: number) => Math.floor((s = (s * 48271) % 2147483647) / 1000) % n;
    const tablet = makePhone('tablet', ownerLogin, 'owner', boss.staffId, shop);
    const phones = [boss, tablet, amina, bilal];
    use(boss);
    const milk = { name: 'Milk', unit: 'litre', price: 3000, costPrice: 1800, category: 'Drinks', emoji: '', photo: null, barcode: '', lowStockAt: 5 } as const;
    await stockActions.createProduct({ ...milk, startingStock: 40 });
    const clients = [await addCustomer('Ali', ''), await addCustomer('Sahra', '0700')];
    await online(...phones);
    let done = 0;
    for (let i = 0; i < 80; i++) {
      const phone = phones[rnd(4)];
      use(phone);
      await new Promise((r) => setTimeout(r, 2));
      const what = rnd(12);
      const name = ['Tea', 'Rice', 'Milk'][rnd(3)];
      if (what < 5) {
        const who = rnd(3) ? clients[rnd(2)] : null;
        const lines: [string, number][] = [[name, name === 'Tea' ? 1 + rnd(4) : 0.25 * (1 + rnd(6))]];
        if (name !== 'Tea') lines.push(['Tea', 1]);
        const cart = await Promise.all(lines.map(([n, qty]) => line(n, qty)));
        const total = cart.reduce((sum, l) => sum + Math.round(l.qty * l.product.price!), 0);
        const clientCredit = who ? Math.min(Math.max(0, -(await balance(who))), total) : 0;
        // Some are paid by mobile money and cash together.
        const left = total - clientCredit;
        const mobile = left > 200 && rnd(2) ? 100 * (1 + rnd(Math.ceil(left / 100) - 1)) : 0;
        const split = mobile ? { mobileBy: 'momo' as const, mobileAmount: mobile } : {};
        await sell(lines, { customerId: who, clientCredit, keepExtra: !!who && !!rnd(2), cashGiven: who ? (mobile ? 1 + rnd(8) : rnd(12)) * 1000 : left - mobile + 500 * rnd(3), ...split });
      } else if (what < 8 && phone.role === 'owner') {
        const sales = await phoneDb.getAll<{ id: string }>('SELECT id FROM sales WHERE returns_sale_id IS NULL ORDER BY created_at, id');
        const sale = sales[rnd(sales.length || 1)];
        const d = sale && (await loadSale(sale.id));
        if (!d || !d.lines.some((l) => l.left > 0)) continue;
        const part = Object.fromEntries(d.lines.map((l) => [l.product.name!, Math.min(l.left, l.product.unit === 'piece' ? rnd(3) : 0.25 * rnd(4))]));
        const all = rnd(2) || Object.values(part).every((q) => q <= 0);
        await takeBack(sale.id, all ? null : part, { reason: (['mistake', 'returned', 'broken'] as const)[rnd(3)], keep: !!d.sale.customer_id && !!rnd(2), asPaid: !!d.sale.mobile_by && rnd(3) > 0 });
        done++;
      } else if (what === 8) await recordRepayment(clients[rnd(2)], 500 * (1 + rnd(5)), 'cash');
      else if (what === 9) await stockActions.addStockMove((await dish(name)).id, 10, 'restock');
      else if (what === 10 && phone.role === 'owner') await phoneDb.execute('UPDATE products SET price = price + 100 WHERE name = ?', [name]);
      else await online(phone);
    }
    await online(...phones);
    await online(...phones);
    expect(done).toBeGreaterThan(0); // (ids are random, so how many differs a little)
    const seen: unknown[] = [];
    for (const p of phones) {
      // (Two owner phones may both take one sale back: only the first is kept, and the second is told.)
      for (const r of refused(p)) expect(r.message).toMatch(/already cancelled this sale/);
      use(p);
      seen.push([await stock('Tea'), await stock('Rice'), await stock('Milk'), await balance(clients[0]), await balance(clients[1])]);
      // Goods: what sales took out is what was sold and not brought back whole.
      const goods = await phoneDb.get<{ sold: number; out: number }>(
        `SELECT (SELECT SUM(i.qty) FROM sale_items i JOIN sales s ON s.id = i.sale_id WHERE COALESCE(s.return_reason, '') <> 'broken') AS sold,
                (SELECT -SUM(qty_change) FROM stock_moves WHERE reason = 'sale') AS out`,
      );
      expect(goods.out, p.name).toBeCloseTo(goods.sold, 3);
      // The book: every sale and return has exactly its own entries.
      const off = `SELECT s.id FROM sales s WHERE s.customer_id IS NOT NULL
                   AND COALESCE(s.book_change, 0) <> (SELECT COALESCE(SUM(e.amount), 0) FROM credit_entries e WHERE e.sale_id = s.id)`;
      expect(await phoneDb.getAll(off), p.name).toEqual([]);
      // Money: each way added up is all the money, and no more goes back by
      // phone than came that way.
      const ways = await phoneDb.get<{ ways: number; money: number }>(
        `SELECT (SELECT SUM(amount) FROM (${moneyInSql('1 = 1')})) AS ways, (SELECT SUM(total - COALESCE(book_change, 0)) FROM sales) AS money`,
      );
      expect(ways.ways, p.name).toBe(ways.money);
      const byPhone = `SELECT s.id FROM sales s WHERE s.returns_sale_id IS NULL AND s.mobile_by IS NOT NULL AND s.mobile_amount
                       + (SELECT COALESCE(SUM(CASE WHEN r.paid_by <> 'cash' THEN r.total - r.book_change ELSE COALESCE(r.mobile_amount, 0) END), 0) FROM sales r WHERE r.returns_sale_id = s.id) < 0`;
      expect(await phoneDb.getAll(byPhone), p.name).toEqual([]);
      // Nothing is brought back more than it was sold.
      const over = `SELECT s.id FROM sales s WHERE s.returns_sale_id IS NULL
                    AND s.total + (SELECT COALESCE(SUM(r.total), 0) FROM sales r WHERE r.returns_sale_id = s.id) < 0`;
      expect(await phoneDb.getAll(over), p.name).toEqual([]);
    }
    for (const other of seen.slice(1)) expect(other).toEqual(seen[0]);
  });

  it('a cashier asks, the owner says no; asks again, and the owner cancels it', async () => {
    use(amina);
    const sale = await sell([['Tea', 1]]);
    await askToCancel(sale, 'I wrote it twice');
    await everyoneOnline();
    use(boss);
    expect((await loadSale(sale))!.sale).toMatchObject({ cancel_note: 'I wrote it twice', cancel_asked_by: amina.staffId, cancel_answer: null });
    await refuseToCancel(sale);
    await everyoneOnline();
    use(amina);
    expect((await loadSale(sale))!.sale.cancel_answer).toBe('no');
    await askToCancel(sale, 'Really twice');
    await everyoneOnline();
    use(boss);
    await takeBack(sale);
    await allAgree();
    use(amina);
    expect((await loadSale(sale))!.sale).toMatchObject({ cancel_note: 'Really twice', cancel_answer: 'yes' });
    expect(await day()).toMatchObject({ sales: 0, count: 0 });
  });
});

it('before the SQL file for paying both ways is run: such a sale goes up as cash, and is not lost', async () => {
  await asAdminSql('alter table sales drop constraint sales_mobile_check, drop column mobile_by, drop column mobile_amount', []);
  use(amina);
  const tea = { ...cash, noStock: false, lines: [await line('Tea', 2)], total: 2000 };
  await saveSale({ ...tea, cashGiven: 500, mobileBy: 'momo', mobileAmount: 1500 });
  await saveSale({ ...tea, cashGiven: 2000 });
  await allAgree();
  expect(await count('sales')).toBe(2);
  expect(refused(amina)).toEqual([]);
  expect(await asAdminSql('select total, paid_by, cash_given from sales where shop_id = $1', [shop])).toEqual([
    { total: 2000, paid_by: 'cash', cash_given: 2000 },
    { total: 2000, paid_by: 'cash', cash_given: 2000 },
  ]);
});

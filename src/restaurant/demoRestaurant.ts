import type { Transaction } from '@powersync/web';
import { LOCAL_SHOP_ID, db, shopId } from '../db/database';
import { setBusinessType } from './restaurantActions';
import { DEMO_MENU, demoDishPhotos } from './demoMenu';
import { demoAmount } from '../lib/shopMoney';
import { payMethods } from '../lib/payments';

// Demo data for a restaurant, to show owners how the app looks when busy:
// a menu sold by the plate, two waiters, a few regular clients, two weeks of
// bills (walk-ins and clients, some on credit) and money spent.
//
// It can be added to a real (online) restaurant and taken out again: every
// row it makes is remembered on this phone, and "Remove demo data" deletes
// exactly those rows and nothing else.

const DEMO_KEY = 'dukaan.restaurantDemo';

type Made = Record<string, string[]>; // table name → ids of the rows the demo made (and 'shop': where)

// The list also says which shop it was made in: after logging in to another
// shop on this phone, that shop has no demo to remove.
export function hasRestaurantDemo() {
  const saved = localStorage.getItem(DEMO_KEY);
  if (saved === null) return false;
  try {
    const madeIn = (JSON.parse(saved) as Made).shop?.[0];
    return !madeIn || madeIn === LOCAL_SHOP_ID || madeIn === shopId();
  } catch {
    return true;
  }
}

const CLIENTS: [string, string][] = [
  ['Faadumo Warsame', '0772 418905'],
  ['Cabdiraxmaan Yuusuf', '0701 552310'],
  ['Xaliimo Maxamed', '0759 330218'],
  ['Axmed Cali', '0782 640117'],
];
const WAITERS = ['Cabdi', 'Xamda'];

// The same "random" numbers every time, so every demo looks the same.
function makeRandom(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}

const dayStartOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

// A time as the UTC text SQLite saves: `daysAgo` days back at a local hour.
function at(daysAgo: number, hour: number, minute: number) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

type Dish = { id: string; name: string; price: number; cost: number };
type Line = { dish: Dish; qty: number };

export async function fillRestaurantDemo() {
  if (hasRestaurantDemo()) return;
  await setBusinessType('restaurant');
  const made: Made = {};
  const remember = (table: string, id: string) => (made[table] ??= []).push(id);
  const random = makeRandom(7);
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const shop = shopId();
  const photos = await demoDishPhotos();

  await db.writeTransaction(async (tx) => {
    const newId = async () => (await tx.get<{ id: string }>('SELECT uuid() AS id')).id;

    // 1. The menu (a dish with the same name already there is used as it is).
    const dishes: Dish[] = [];
    for (const m of DEMO_MENU) {
      const found = await tx.getOptional<{ id: string; price: number; cost_price: number | null }>(
        'SELECT id, price, cost_price FROM products WHERE name = ?',
        [m.name],
      );
      if (found) {
        dishes.push({ id: found.id, name: m.name, price: found.price, cost: found.cost_price ?? demoAmount(m.cost) });
        continue;
      }
      const id = await newId();
      await tx.execute(
        `INSERT INTO products (id, shop_id, name, unit, price, cost_price, category, emoji, photo, low_stock_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        [id, shop, m.name, m.plate ? 'kg' : 'piece', demoAmount(m.price), demoAmount(m.cost), m.category, m.emoji, photos[m.name] || null, at(15, 8, 0)],
      );
      remember('products', id);
      dishes.push({ id, name: m.name, price: demoAmount(m.price), cost: demoAmount(m.cost) });
    }
    const dish = (name: string) => dishes.find((x) => x.name === name)!;

    // 2. Regular clients.
    const clients: string[] = [];
    for (const [name, phone] of CLIENTS) {
      const id = await newId();
      await tx.execute(`INSERT INTO customers (id, shop_id, name, phone, created_at) VALUES (?, ?, ?, ?, ?)`, [
        id,
        shop,
        name,
        phone,
        at(15, 8, 0),
      ]);
      remember('customers', id);
      clients.push(id);
    }

    // 3. Two waiters. Their PIN is a random scramble nobody knows, so nobody
    // can log in as them; they are only there so the Report shows each
    // waiter's money. The owner takes a few bills too.
    const waiters: string[] = [];
    for (const name of WAITERS) {
      const id = await newId();
      await tx.execute(
        `INSERT INTO staff (id, shop_id, name, role, pin_hash, created_at) VALUES (?, ?, ?, 'cashier', ?, ?)`,
        [id, shop, name, `demo-${id}`, at(15, 8, 0)],
      );
      remember('staff', id);
      waiters.push(id);
    }
    const owner = await tx.getOptional<{ id: string }>("SELECT id FROM staff WHERE role = 'owner' LIMIT 1");
    const whoServes = () => {
      const r = random();
      return r < 0.45 ? waiters[0] : r < 0.85 ? waiters[1] : (owner?.id ?? null);
    };

    // A lunch or dinner plate: any mix the client asks for, by ¼, ½ or full
    // plate, often with a banana, salad or a drink.
    function plate(): Line[] {
      const lines: Line[] = [];
      const bases = ['Bariis', 'Baasto', 'Baradho'];
      if (random() < 0.45) {
        // half and half: ½ rice + ½ pasta, for example
        const a = pick(bases);
        const b = pick(bases.filter((x) => x !== a));
        lines.push({ dish: dish(a), qty: 0.5 }, { dish: dish(b), qty: 0.5 });
      } else {
        lines.push({ dish: dish(pick(bases)), qty: pick([0.5, 0.75, 1, 1]) });
      }
      lines.push({ dish: dish(pick(['Hilib ari', 'Hilib ari', 'Hilib geel', 'Digaag', 'Kalluun', 'Suqaar'])), qty: pick([0.25, 0.5, 0.5, 1]) });
      if (random() < 0.5) lines.push({ dish: dish('Moos'), qty: 1 });
      if (random() < 0.25) lines.push({ dish: dish('Salaar'), qty: 1 });
      if (random() < 0.3) lines.push({ dish: dish('Sabaayad'), qty: pick([1, 2]) });
      if (random() < 0.6) lines.push({ dish: dish(pick(['Cabitaan cambe', 'Caano geel', 'Shaah caano'])), qty: 1 });
      return lines;
    }
    // Breakfast: canjeero or chapati by the piece, eggs, tea.
    function breakfast(): Line[] {
      const lines: Line[] = [{ dish: dish(pick(['Canjeero', 'Sabaayad', 'Muufo'])), qty: pick([2, 2, 3, 4]) }];
      if (random() < 0.4) lines.push({ dish: dish('Ukun'), qty: pick([1, 2]) });
      if (random() < 0.3) lines.push({ dish: dish('Suqaar'), qty: 0.5 });
      lines.push({ dish: dish('Shaah caano'), qty: pick([1, 1, 2]) });
      return lines;
    }

    // Ways to pay this shop takes, other than cash (EVC, Zaad, MoMo...).
    const phoneMoney = payMethods().map((m) => m.id).filter((id) => id !== 'cash');
    const note = demoAmount(5000); // a common note, to work out the change

    let dayFood = 0; // what the day's dishes cost, from the menu (for the market shopping)

    // Saves one paid bill, the same rows the Sell screen saves.
    async function bill(lines: Line[], createdAt: string, staffId: string | null, clientId: string | null, onCredit: number) {
      const total = lines.reduce((sum, l) => sum + Math.round(l.qty * l.dish.price), 0);
      dayFood += lines.reduce((sum, l) => sum + l.qty * l.dish.cost, 0);
      const r = random();
      // Cash most of the time, else the shop's own phone money or bank.
      const by = r < 0.6 || phoneMoney.length === 0 ? 'cash' : phoneMoney[r < 0.85 ? 0 : 1 % phoneMoney.length];
      const credit = Math.min(onCredit, total);
      const cashGiven = by === 'cash' && !credit ? Math.ceil(total / note) * note : null;
      const saleId = await newId();
      await tx.execute(
        `INSERT INTO sales (id, shop_id, customer_id, total, paid_by, cash_given, change_given, book_change, staff_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [saleId, shop, clientId, total, by, cashGiven, cashGiven ? cashGiven - total : 0, credit, staffId, createdAt],
      );
      remember('sales', saleId);
      for (const l of lines) {
        const itemId = await newId();
        await tx.execute(
          `INSERT INTO sale_items (id, shop_id, sale_id, product_id, qty, unit_price, unit_cost) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [itemId, shop, saleId, l.dish.id, l.qty, l.dish.price, l.dish.cost],
        );
        remember('sale_items', itemId);
      }
      if (credit && clientId) {
        const entryId = await newId();
        await tx.execute(
          `INSERT INTO credit_entries (id, shop_id, customer_id, amount, sale_id, staff_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [entryId, shop, clientId, credit, saleId, staffId, createdAt],
        );
        remember('credit_entries', entryId);
      }
    }

    // 4. Two weeks of bills (today: the morning and lunch so far).
    const nowHour = new Date().getHours();
    for (let daysAgo = 14; daysAgo >= 0; daysAgo--) {
      dayFood = 0;
      const bills = daysAgo === 0 ? (nowHour < 7 ? 0 : Math.min(30, (nowHour - 6) * 3)) : 28 + Math.floor(random() * 14);
      for (let n = 0; n < bills; n++) {
        let hour = 6 + Math.floor(random() * 15); // 6:00 to 20:59
        if (daysAgo === 0) hour = Math.min(hour, Math.max(6, nowHour - 1));
        const createdAt = at(daysAgo, hour, Math.floor(random() * 59));
        // Most are walk-ins; now and then a regular, who sometimes eats on credit.
        const client = random() < 0.15 ? pick(clients) : null;
        const lines = hour < 10 ? breakfast() : plate();
        const onCredit = client && random() < 0.35 ? (random() < 0.5 ? Infinity : demoAmount(5000)) : 0;
        await bill(lines, createdAt, whoServes(), client, onCredit);
      }

      // Daily costs (see src/costs/). The market shopping is a little more
      // than the food in the day's dishes, like in a real kitchen.
      const round = (n: number) => Math.round(n / demoAmount(1000)) * demoAmount(1000);
      const spend: [string, number, string, string][] = [
        ['charcoal', demoAmount(15000 + Math.floor(random() * 4) * 5000), 'cash', ''],
        ['market', round(dayFood * (1.02 + random() * 0.08)), 'cash', 'Meat, rice, vegetables'],
      ];
      if (daysAgo % 3 === 1) spend.push(['water', demoAmount(24000), phoneMoney[0] ?? 'cash', '']);
      if (daysAgo === 0 && nowHour < 10) spend.length = 0;
      for (const [type, amount, paidBy, note] of spend) {
        if (!(amount > 0)) continue;
        const id = await newId();
        await tx.execute(
          `INSERT INTO expenses (id, shop_id, type, amount, note, paid_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [id, shop, type, amount, note || null, paidBy, at(daysAgo, 7, 30)],
        );
        remember('expenses', id);
      }
    }

    // Monthly costs, paid on the 1st of each month the two weeks touch.
    const today = new Date();
    const firsts = [new Date(today.getFullYear(), today.getMonth(), 1)];
    const twoWeeksAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 14);
    if (twoWeeksAgo.getMonth() !== today.getMonth()) firsts.push(new Date(twoWeeksAgo.getFullYear(), twoWeeksAgo.getMonth(), 1));
    const monthly: [string, number, string][] = [
      ['rent', demoAmount(900000), 'cash'],
      ['staff', demoAmount(1200000), phoneMoney[0] ?? 'cash'],
      ['power', demoAmount(180000), phoneMoney[1] ?? phoneMoney[0] ?? 'cash'],
    ];
    for (const first of firsts) {
      const daysAgo = Math.round((dayStartOf(today) - first.getTime()) / 86_400_000);
      for (const [type, amount, paidBy] of monthly) {
        const id = await newId();
        await tx.execute(`INSERT INTO expenses (id, shop_id, type, amount, paid_by, created_at) VALUES (?, ?, ?, ?, ?, ?)`, [
          id,
          shop,
          type,
          amount,
          paidBy,
          at(daysAgo, 8, 0),
        ]);
        remember('expenses', id);
      }
    }
  });

  localStorage.setItem(DEMO_KEY, JSON.stringify({ ...made, shop: [shop] }));
}

// Deletes exactly the rows the demo made (online too, once synced).
// Dishes that a real sale or order uses since then are kept.
export async function removeRestaurantDemo() {
  let made: Made;
  try {
    made = JSON.parse(localStorage.getItem(DEMO_KEY) ?? '{}');
  } catch {
    made = {};
  }
  await db.writeTransaction(async (tx) => {
    // Children before parents. (Orders and their dishes only come from an
    // older demo that still had tables and a kitchen.)
    for (const table of ['order_items', 'orders', 'credit_entries', 'sale_items', 'sales', 'expenses']) {
      await deleteIds(tx, table, made[table] ?? []);
    }
    // A demo client or dish that real rows now use stays.
    await deleteIds(tx, 'customers', made.customers ?? [], [
      'SELECT customer_id FROM sales',
      'SELECT customer_id FROM credit_entries',
      'SELECT customer_id FROM orders',
    ]);
    await deleteIds(tx, 'products', made.products ?? [], ['SELECT product_id FROM sale_items', 'SELECT product_id FROM order_items']);
    // The demo waiters (they never had a PIN anyone knows, so they made no real sales).
    await deleteIds(tx, 'staff', made.staff ?? [], ['SELECT staff_id FROM sales']);
  });
  localStorage.removeItem(DEMO_KEY);
}

async function deleteIds(tx: Transaction, table: string, ids: string[], stillUsed: string[] = []) {
  const keep = stillUsed.map((sql) => `AND id NOT IN (${sql} WHERE ${sql.split(' ')[1]} IS NOT NULL)`).join(' ');
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    await tx.execute(`DELETE FROM ${table} WHERE id IN (${part.map(() => '?').join(',')}) ${keep}`, part);
  }
}

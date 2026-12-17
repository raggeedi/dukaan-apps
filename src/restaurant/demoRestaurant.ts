import type { Transaction } from '@powersync/web';
import { db, shopId } from '../db/database';
import { setBusinessType } from './restaurantActions';

// Demo data for a restaurant, to show owners how the app looks when busy:
// a menu, tables with open orders, tickets in the kitchen, takeaways and
// deliveries, two weeks of paid bills, money spent, and a few regulars.
//
// It can be added to a real (online) restaurant and taken out again: every
// row it makes is remembered on this phone, and "Remove demo data" deletes
// exactly those rows and nothing else.

const DEMO_KEY = 'dukaan.restaurantDemo';

type Made = Record<string, string[]>; // table name → ids of the rows the demo made

export const hasRestaurantDemo = () => localStorage.getItem(DEMO_KEY) !== null;

// name, price, cost of one plate, group, picture
const DISHES: [string, number, number, string, string][] = [
  ['Bariis iyo hilib ari', 15000, 6000, 'Rice & meat', '🍛'],
  ['Bariis iyo hilib geel', 17000, 7500, 'Rice & meat', '🍖'],
  ['Baasto iyo hilib', 12000, 4500, 'Rice & meat', '🍝'],
  ['Suqaar', 12000, 5000, 'Rice & meat', '🥩'],
  ['Kalluun iyo bariis', 16000, 7000, 'Rice & meat', '🐟'],
  ['Digaag iyo bariis', 14000, 6000, 'Rice & meat', '🍗'],
  ['Canjeero iyo beer', 8000, 3000, 'Breakfast', '🫓'],
  ['Muufo iyo suqaar', 9000, 3500, 'Breakfast', '🫓'],
  ['Sambuus', 1000, 400, 'Snacks', '🥟'],
  ['Shaah caano', 1000, 300, 'Drinks', '☕'],
  ['Cabitaan cambe', 3000, 1200, 'Drinks', '🥤'],
  ['Caano geel', 2500, 1200, 'Drinks', '🥛'],
  ['Moos', 1000, 400, 'Other', '🍌'],
];

const CLIENTS: [string, string][] = [
  ['Faadumo Warsame', '0772 418905'],
  ['Cabdiraxmaan Yuusuf', '0701 552310'],
  ['Xaliimo Maxamed', '0759 330218'],
  ['Axmed Cali', '0782 640117'],
];
const RIDERS = ['Hassan', 'Musa', 'Ibrahim'];
const ADDRESSES = ['Kisenyi, near Masjid Noor', 'Kisenyi, 2nd floor above the pharmacy', 'Old Kampala, Gaddafi Road', 'Nakasero, Market Street'];

// The same "random" numbers every time, so every demo looks the same.
function makeRandom(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}

// A time as the UTC text SQLite saves: `daysAgo` days back at a local hour.
function at(daysAgo: number, hour: number, minute: number) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}
// A few minutes ago.
function minsAgo(minutes: number) {
  return new Date(Date.now() - minutes * 60_000).toISOString().slice(0, 19).replace('T', ' ');
}
const plus = (time: string, minutes: number) =>
  new Date(new Date(time.replace(' ', 'T') + 'Z').getTime() + minutes * 60_000).toISOString().slice(0, 19).replace('T', ' ');

type Dish = { id: string; name: string; price: number; cost: number };
type Line = { dish: Dish; qty: number; note?: string };
type OrderPlan = {
  kind: 'table' | 'takeaway' | 'delivery';
  tableId?: string | null;
  customer?: { id: string; name: string; phone: string } | null;
  address?: string;
  rider?: string;
  fee?: number;
  createdAt: string;
  lines: Line[];
  // Where the dishes are: not sent, cooking, ready, or taken to the table.
  stage: 'new' | 'cooking' | 'ready' | 'served';
  billAsked?: boolean;
  out?: boolean;
  // Paid: how, and for a regular, how much went in the credit book.
  paid?: { by: 'cash' | 'momo' | 'airtel'; onCredit?: number };
};

export async function fillRestaurantDemo() {
  if (hasRestaurantDemo()) return;
  await setBusinessType('restaurant'); // makes sure there are tables
  const made: Made = {};
  const remember = (table: string, id: string) => (made[table] ??= []).push(id);
  const random = makeRandom(7);
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const shop = shopId();

  await db.writeTransaction(async (tx) => {
    const newId = async () => (await tx.get<{ id: string }>('SELECT uuid() AS id')).id;

    // 1. The menu (a dish with the same name already there is used as it is).
    const dishes: Dish[] = [];
    for (const [name, price, cost, category, emoji] of DISHES) {
      const found = await tx.getOptional<{ id: string; price: number; cost_price: number | null }>(
        'SELECT id, price, cost_price FROM products WHERE name = ?',
        [name],
      );
      if (found) {
        dishes.push({ id: found.id, name, price: found.price, cost: found.cost_price ?? cost });
        continue;
      }
      const id = await newId();
      await tx.execute(
        `INSERT INTO products (id, shop_id, name, unit, price, cost_price, category, emoji, low_stock_at, created_at)
         VALUES (?, ?, ?, 'piece', ?, ?, ?, ?, 0, ?)`,
        [id, shop, name, price, cost, category, emoji, at(15, 8, 0)],
      );
      remember('products', id);
      dishes.push({ id, name, price, cost });
    }
    const dish = (name: string) => dishes.find((d) => d.name === name)!;
    const mains = dishes.filter((d) => d.price >= 8000);
    const small = dishes.filter((d) => d.price < 8000);

    // 2. Regular customers.
    const clients: { id: string; name: string; phone: string }[] = [];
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
      clients.push({ id, name, phone });
    }

    const tables = await tx.getAll<{ id: string; name: string }>('SELECT id, name FROM restaurant_tables ORDER BY sort, name');
    const tableId = (n: number) => tables[n % tables.length]?.id ?? null;

    // 3. Saves one order: the order, its dishes, and if paid the sale.
    async function save(o: OrderPlan, number: number) {
      const orderId = await newId();
      const dishesTotal = o.lines.reduce((s, l) => s + l.qty * l.dish.price, 0);
      const total = dishesTotal + (o.fee ?? 0);
      let saleId: string | null = null;
      const closedAt = plus(o.createdAt, 35 + Math.floor(random() * 30));

      if (o.paid) {
        saleId = await newId();
        const onCredit = o.paid.onCredit ?? 0;
        const cashGiven = o.paid.by === 'cash' && !onCredit ? Math.ceil(total / 5000) * 5000 : null;
        await tx.execute(
          `INSERT INTO sales (id, shop_id, customer_id, total, paid_by, cash_given, change_given, book_change, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [saleId, shop, o.customer?.id ?? null, total, o.paid.by, cashGiven, cashGiven ? cashGiven - total : 0, onCredit, closedAt],
        );
        remember('sales', saleId);
        for (const l of o.lines) {
          const itemId = await newId();
          await tx.execute(
            `INSERT INTO sale_items (id, shop_id, sale_id, product_id, qty, unit_price, unit_cost) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [itemId, shop, saleId, l.dish.id, l.qty, l.dish.price, l.dish.cost],
          );
          remember('sale_items', itemId);
        }
        if (onCredit && o.customer) {
          const entryId = await newId();
          await tx.execute(
            `INSERT INTO credit_entries (id, shop_id, customer_id, amount, sale_id, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
            [entryId, shop, o.customer.id, onCredit, saleId, closedAt],
          );
          remember('credit_entries', entryId);
        }
      }

      await tx.execute(
        `INSERT INTO orders (id, shop_id, number, kind, table_id, customer_id, customer_name, phone, address, rider,
                             delivery_fee, status, bill_asked_at, out_at, sale_id, created_at, closed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderId,
          shop,
          number,
          o.kind,
          o.tableId ?? null,
          o.customer?.id ?? null,
          o.customer?.name ?? null,
          o.customer?.phone ?? null,
          o.address ?? null,
          o.rider ?? null,
          o.fee ?? 0,
          o.paid ? 'paid' : 'open',
          o.billAsked ? minsAgo(2) : null,
          o.out ? minsAgo(6) : null,
          saleId,
          o.createdAt,
          o.paid ? closedAt : null,
        ],
      );
      remember('orders', orderId);

      const sent = o.stage === 'new' ? null : plus(o.createdAt, 1);
      const ready = o.stage === 'ready' || o.stage === 'served' ? plus(o.createdAt, 16) : null;
      const served = o.stage === 'served' ? plus(o.createdAt, 18) : null;
      for (const l of o.lines) {
        const itemId = await newId();
        await tx.execute(
          `INSERT INTO order_items (id, shop_id, order_id, product_id, qty, unit_price, note, sent_at, ready_at, served_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [itemId, shop, orderId, l.dish.id, l.qty, l.dish.price, l.note ?? null, sent, ready, served, o.createdAt],
        );
        remember('order_items', itemId);
      }
    }

    // A meal: one or two main dishes, and often tea, juice or sambuus.
    function meal(): Line[] {
      const lines: Line[] = [{ dish: pick(mains), qty: 1 + Math.floor(random() * 3) }];
      if (random() < 0.4) lines.push({ dish: pick(mains), qty: 1 });
      if (random() < 0.8) lines.push({ dish: pick(small), qty: 1 + Math.floor(random() * 4) });
      // The same dish twice becomes one line.
      return lines.filter((l, i) => lines.findIndex((x) => x.dish.id === l.dish.id) === i);
    }
    function payment(): OrderPlan['paid'] {
      const r = random();
      return { by: r < 0.6 ? 'cash' : r < 0.85 ? 'momo' : 'airtel' };
    }

    // 4. Two weeks of paid bills (today: the morning and lunch so far).
    const nowHour = new Date().getHours();
    for (let daysAgo = 14; daysAgo >= 0; daysAgo--) {
      const bills = daysAgo === 0 ? (nowHour < 8 ? 0 : Math.min(20, (nowHour - 7) * 2)) : 14 + Math.floor(random() * 12);
      for (let n = 0; n < bills; n++) {
        let hour = 7 + Math.floor(random() * 14); // 7:00 to 20:59
        if (daysAgo === 0) hour = Math.min(hour, Math.max(7, nowHour - 1));
        const createdAt = at(daysAgo, hour, Math.floor(random() * 50));
        const r = random();
        const kind = r < 0.65 ? 'table' : r < 0.85 ? 'takeaway' : 'delivery';
        const regular = kind === 'delivery' || random() < 0.15 ? pick(clients) : null;
        const paid = payment();
        // Now and then a regular eats on credit and pays later.
        if (regular && random() < 0.25) paid!.onCredit = 1;
        const plan: OrderPlan = {
          kind,
          tableId: kind === 'table' ? tableId(Math.floor(random() * 8)) : null,
          customer: regular,
          address: kind === 'delivery' ? pick(ADDRESSES) : undefined,
          rider: kind === 'delivery' ? pick(RIDERS) : undefined,
          fee: kind === 'delivery' ? pick([2000, 3000]) : 0,
          createdAt,
          lines: kind === 'table' && hour < 11 ? [{ dish: dish('Canjeero iyo beer'), qty: 2 }, { dish: dish('Shaah caano'), qty: 2 }] : meal(),
          stage: 'served',
          out: kind === 'delivery',
          paid,
        };
        if (plan.paid?.onCredit) {
          const total = plan.lines.reduce((s, l) => s + l.qty * l.dish.price, 0) + (plan.fee ?? 0);
          plan.paid.onCredit = total;
        }
        await save(plan, n + 1);
      }

      // Money spent that day.
      const spend: [string, number][] = [
        ['Gas / charcoal', 15000 + Math.floor(random() * 4) * 5000],
        ['Market (meat, rice, vegetables)', 80000 + Math.floor(random() * 8) * 10000],
      ];
      if (daysAgo % 7 === 3) spend.push(['Staff pay', 150000]);
      if (daysAgo === 0 && nowHour < 10) spend.length = 0;
      for (const [note, amount] of spend) {
        const id = await newId();
        await tx.execute(
          `INSERT INTO expenses (id, shop_id, amount, note, paid_by, created_at) VALUES (?, ?, ?, ?, 'cash', ?)`,
          [id, shop, amount, note, at(daysAgo, 7, 30)],
        );
        remember('expenses', id);
      }
    }

    // 5. Right now: busy tables, the kitchen, a takeaway and deliveries.
    const open: OrderPlan[] = [
      {
        kind: 'table',
        tableId: tableId(0),
        createdAt: minsAgo(24),
        stage: 'cooking',
        lines: [
          { dish: dish('Bariis iyo hilib geel'), qty: 2 },
          { dish: dish('Suqaar'), qty: 1 },
          { dish: dish('Caano geel'), qty: 2 },
        ],
      },
      {
        kind: 'table',
        tableId: tableId(2),
        createdAt: minsAgo(48),
        stage: 'served',
        billAsked: true,
        lines: [
          { dish: dish('Bariis iyo hilib ari'), qty: 2 },
          { dish: dish('Canjeero iyo beer'), qty: 1 },
          { dish: dish('Shaah caano'), qty: 3 },
        ],
      },
      {
        kind: 'table',
        tableId: tableId(3),
        createdAt: minsAgo(17),
        stage: 'ready',
        lines: [
          { dish: dish('Bariis iyo hilib ari'), qty: 2, note: "Basbaas la'aan" },
          { dish: dish('Shaah caano'), qty: 3 },
        ],
      },
      {
        kind: 'table',
        tableId: tableId(5),
        createdAt: minsAgo(4),
        stage: 'cooking',
        lines: [
          { dish: dish('Kalluun iyo bariis'), qty: 1 },
          { dish: dish('Digaag iyo bariis'), qty: 2 },
          { dish: dish('Cabitaan cambe'), qty: 3 },
        ],
      },
      {
        kind: 'table',
        tableId: tableId(6),
        createdAt: minsAgo(31),
        stage: 'served',
        lines: [
          { dish: dish('Baasto iyo hilib'), qty: 1 },
          { dish: dish('Sambuus'), qty: 4 },
        ],
      },
      {
        kind: 'takeaway',
        createdAt: minsAgo(9),
        stage: 'cooking',
        lines: [
          { dish: dish('Sambuus'), qty: 6 },
          { dish: dish('Shaah caano'), qty: 2 },
        ],
      },
      {
        kind: 'delivery',
        customer: clients[0],
        address: ADDRESSES[0],
        rider: 'Hassan',
        fee: 3000,
        createdAt: minsAgo(13),
        stage: 'cooking',
        lines: [
          { dish: dish('Baasto iyo hilib'), qty: 3 },
          { dish: dish('Cabitaan cambe'), qty: 3 },
        ],
      },
      {
        kind: 'delivery',
        customer: clients[1],
        address: ADDRESSES[2],
        rider: 'Musa',
        fee: 2000,
        createdAt: minsAgo(27),
        stage: 'served',
        out: true,
        lines: [{ dish: dish('Bariis iyo hilib ari'), qty: 2 }],
      },
    ];
    const today = await tx.get<{ n: number }>('SELECT count(*) AS n FROM orders WHERE datetime(created_at) >= ?', [at(0, 0, 0)]);
    let number = today.n;
    for (const o of open) await save(o, ++number);
  });

  localStorage.setItem(DEMO_KEY, JSON.stringify(made));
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
    // Children before parents: dishes of orders, orders, then sales.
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

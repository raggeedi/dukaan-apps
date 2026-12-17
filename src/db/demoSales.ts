import { db, shopId } from './database';

// Fake clients and 30 days of fake sales, so every screen has something
// to show while you are learning. It runs only when there are no sales yet.
// Remove the call in main.tsx before using the app for a real shop.

const DEMO_CLIENTS: [string, string][] = [
  ['Mama Aisha', '0772 123456'],
  ['John Okello', '0701 987654'],
  ['Sarah Nakato', '0759 220311'],
  ['Peter Mugisha', '0782 554120'],
  ['Grace Atim', '0704 731905'],
  ['Musa Kato', '0776 410287'],
  ['Halima Nantongo', '0753 908144'],
];

// A tiny random number maker that gives the same numbers every time,
// so everyone who opens the demo sees the same data.
function makeRandom(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}

// A UTC time as SQLite text, `daysAgo` days back at a given local hour.
// Never in the future: a time later than now today becomes a bit before now.
function timeAt(daysAgo: number, hour: number, minute: number) {
  const now = new Date();
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  if (d > now) d.setTime(now.getTime() - (hour * 60 + minute) * 5000);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

type ProductRow = { id: string; name: string; unit: string | null; price: number; cost_price: number | null };

export async function seedDemoSales() {
  const row = await db.get<{ count: number }>('SELECT count(*) AS count FROM sales');
  if (row.count > 0) return; // There are already sales: do nothing.

  const products = await db.getAll<ProductRow>('SELECT id, name, unit, price, cost_price FROM products ORDER BY name');
  if (products.length === 0) return;
  const random = makeRandom(42);
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];

  await db.writeTransaction(async (tx) => {
    // 1. Make sure all demo clients exist, and remember their ids.
    const clientIds: string[] = [];
    for (const [name, phone] of DEMO_CLIENTS) {
      const found = await tx.getOptional<{ id: string }>('SELECT id FROM customers WHERE name = ?', [name]);
      if (found) {
        clientIds.push(found.id);
        continue;
      }
      const { id } = await tx.get<{ id: string }>('SELECT uuid() AS id');
      await tx.execute(
        `INSERT INTO customers (id, shop_id, name, phone, created_at) VALUES (?, ?, ?, ?, ?)`,
        [id, shopId(), name, phone, timeAt(31, 9, 0)],
      );
      clientIds.push(id);
    }

    // 3. About 2-4 sales a day for the last 30 days (more today).
    for (let daysAgo = 29; daysAgo >= 0; daysAgo--) {
      const salesToday = daysAgo === 0 ? 6 : 2 + Math.floor(random() * 3);
      for (let n = 0; n < salesToday; n++) {
        const createdAt = timeAt(daysAgo, 8 + Math.floor(random() * 11), Math.floor(random() * 60));

        // Pick 1-3 different products, 1-3 of each (¼ to 1½ kg of a kg product).
        const lines = new Map<string, { p: ProductRow; qty: number }>();
        const count = 1 + Math.floor(random() * 3);
        for (let i = 0; i < count; i++) {
          const p = pick(products);
          const more = p.unit === 'kg' ? 0.25 * (1 + Math.floor(random() * 6)) : 1 + Math.floor(random() * 3);
          lines.set(p.id, { p, qty: (lines.get(p.id)?.qty ?? 0) + more });
        }
        const total = [...lines.values()].reduce((sum, l) => sum + Math.round(l.qty * l.p.price), 0);

        // Who and how: mostly walk-ins paying cash, some mobile money,
        // and about a third are clients (who sometimes pay less or more).
        const isClient = random() < 0.35;
        const customerId = isClient ? pick(clientIds) : null;
        const r = random();
        const paidBy = r < 0.6 ? 'cash' : r < 0.8 ? 'momo' : 'airtel';

        let cashGiven: number | null = null;
        let change = 0;
        let bookChange = 0;
        if (paidBy === 'cash') {
          if (isClient && random() < 0.35) {
            // Paid only about half (you demand the rest).
            cashGiven = Math.floor(total / 2 / 1000) * 1000;
            bookChange = total - cashGiven;
          } else if (isClient && random() < 0.2) {
            // Paid with a bigger note and left the extra (client demands it).
            cashGiven = Math.ceil((total + 1) / 10000) * 10000;
            bookChange = total - cashGiven;
          } else {
            cashGiven = Math.ceil(total / 1000) * 1000;
            change = cashGiven - total;
          }
        }

        const { id: saleId } = await tx.get<{ id: string }>('SELECT uuid() AS id');
        await tx.execute(
          `INSERT INTO sales (id, shop_id, customer_id, total, paid_by, cash_given, change_given, book_change, staff_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, (SELECT id FROM staff WHERE role = 'owner' LIMIT 1), ?)`,
          [saleId, shopId(), customerId, total, paidBy, cashGiven, change, bookChange, createdAt],
        );
        if (bookChange !== 0) {
          await tx.execute(
            `INSERT INTO credit_entries (id, shop_id, customer_id, amount, sale_id, created_at)
             VALUES (uuid(), ?, ?, ?, ?, ?)`,
            [shopId(), customerId, bookChange, saleId, createdAt],
          );
        }
        for (const { p, qty } of lines.values()) {
          await tx.execute(
            `INSERT INTO sale_items (id, shop_id, sale_id, product_id, qty, unit_price, unit_cost)
             VALUES (uuid(), ?, ?, ?, ?, ?, ?)`,
            [shopId(), saleId, p.id, qty, p.price, p.cost_price],
          );
          await tx.execute(
            `INSERT INTO stock_moves (id, shop_id, product_id, qty_change, reason, created_at)
             VALUES (uuid(), ?, ?, ?, 'sale', ?)`,
            [shopId(), p.id, -qty, createdAt],
          );
        }
      }

      // Now and then a client pays back part of what you demand from them.
      if (daysAgo % 6 === 3) {
        const clientId = pick(clientIds);
        const { balance } = await tx.get<{ balance: number }>(
          'SELECT COALESCE(SUM(amount), 0) AS balance FROM credit_entries WHERE customer_id = ?',
          [clientId],
        );
        if (balance >= 2000) {
          await tx.execute(
            `INSERT INTO credit_entries (id, shop_id, customer_id, amount, paid_by, created_at)
             VALUES (uuid(), ?, ?, ?, ?, ?)`,
            [shopId(), clientId, -Math.floor(balance / 2000) * 1000, pick(['cash', 'momo', 'airtel']), timeAt(daysAgo, 17, 30)],
          );
        }
      }
    }

    // 4. Top up stock so it ends at sensible numbers: bread, oil and matches
    //    end low (3) to show the warning, the others between 15 and 30.
    for (const p of products) {
      const { onHand } = await tx.get<{ onHand: number }>(
        'SELECT COALESCE(SUM(qty_change), 0) AS onHand FROM stock_moves WHERE product_id = ?',
        [p.id],
      );
      // Rice (sold by kg) ends low too, at 1.75 kg; other kg products at 24.5 kg.
      const target =
        p.unit === 'kg'
          ? p.name === 'Rice' ? 1.75 : 24.5
          : ['Bread', 'Cooking oil 1L', 'Matchbox'].includes(p.name) ? 3 : 15 + Math.floor(random() * 16);
      const qty = Math.round((target - onHand) * 10000) / 10000;
      if (qty !== 0) {
        await tx.execute(
          `INSERT INTO stock_moves (id, shop_id, product_id, qty_change, reason, created_at)
           VALUES (uuid(), ?, ?, ?, ?, ?)`,
          [shopId(), p.id, qty, qty > 0 ? 'restock' : 'adjust', timeAt(1, 19, 0)],
        );
      }
    }
  });
}

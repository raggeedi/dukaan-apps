import { db, DEMO_SHOP_ID } from '../db/database';

// Saves a new client and returns their id, so the checkout can select them.
export async function addCustomer(name: string, phone: string) {
  const { id } = await db.get<{ id: string }>('SELECT uuid() AS id');
  await db.execute(
    `INSERT INTO customers (id, shop_id, name, phone, created_at)
     VALUES (?, ?, ?, ?, datetime('now'))`,
    [id, DEMO_SHOP_ID, name, phone || null],
  );
  return id;
}

// Records money a client paid back. It is saved as a negative amount,
// so their balance (the sum of their entries) goes down.
export async function recordRepayment(customerId: string, amount: number, paidBy: string) {
  await db.execute(
    `INSERT INTO credit_entries (id, shop_id, customer_id, amount, paid_by, created_at)
     VALUES (uuid(), ?, ?, ?, ?, datetime('now'))`,
    [DEMO_SHOP_ID, customerId, -amount, paidBy],
  );
}

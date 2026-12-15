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

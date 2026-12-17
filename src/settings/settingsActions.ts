import { db, shopId, markDemoCleared } from '../db/database';
import { hashPin } from '../lib/pin';

// Saves the shop's name and currency.
export async function saveShop(name: string, currency: string) {
  // There is only one shop on a phone, so every shop row is updated.
  await db.execute('UPDATE shops SET name = ?, currency = ?', [name, currency]);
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

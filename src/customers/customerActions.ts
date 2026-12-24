import { currentStaffId, db, shopId } from '../db/database';

// Saves a new client and returns their id, so the checkout can select them.
export async function addCustomer(name: string, phone: string) {
  const { id } = await db.get<{ id: string }>('SELECT uuid() AS id');
  await db.execute(
    `INSERT INTO customers (id, shop_id, name, phone, created_at)
     VALUES (?, ?, ?, ?, strftime('%Y-%m-%d %H:%M:%f', 'now'))`,
    [id, shopId(), name, phone || null],
  );
  return id;
}

// Is this client in the app already: the very same name, or the same phone? Two
// rows for one person split what they owe. Returns who, to ask first.
export async function sameClient(name: string, phone: string) {
  const digits = phone.replace(/\D/g, '');
  const all = await db.getAll<{ name: string | null; phone: string | null }>('SELECT name, phone FROM customers');
  const same = all.find(
    (c) =>
      (c.name ?? '').trim().toLowerCase() === name.trim().toLowerCase() ||
      (digits.length > 5 && (c.phone ?? '').replace(/\D/g, '') === digits),
  );
  return same ? [same.name, same.phone].filter(Boolean).join(' · ') : '';
}

// Records money a client paid back. It is saved as a negative amount,
// so their balance (the sum of their entries) goes down.
export async function recordRepayment(customerId: string, amount: number, paidBy: string) {
  await db.execute(
    `INSERT INTO credit_entries (id, shop_id, customer_id, amount, paid_by, staff_id, created_at)
     VALUES (uuid(), ?, ?, ?, ?, ?, strftime('%Y-%m-%d %H:%M:%f', 'now'))`,
    [shopId(), customerId, -amount, paidBy, currentStaffId()],
  );
}

// Gives back money the shop held for a client (they left extra before).
// Saved as a + entry with no sale: their balance goes back up towards 0, and
// the Report counts it as money that went out of the drawer.
export async function recordGiveBack(customerId: string, amount: number, paidBy: string) {
  await db.execute(
    `INSERT INTO credit_entries (id, shop_id, customer_id, amount, paid_by, staff_id, created_at)
     VALUES (uuid(), ?, ?, ?, ?, ?, strftime('%Y-%m-%d %H:%M:%f', 'now'))`,
    [shopId(), customerId, amount, paidBy, currentStaffId()],
  );
}

// Fixes a client's name or phone (owner only; the online database refuses it from workers).
export async function updateCustomer(customerId: string, name: string, phone: string) {
  await db.execute('UPDATE customers SET name = ?, phone = ? WHERE id = ?', [name, phone || null, customerId]);
}

// Deletes a client added by mistake (a double, a typo). Only a client with no
// sales, book entries or orders: their history must never disappear. Returns
// false (and deletes nothing) when the client has any.
export async function deleteCustomer(customerId: string) {
  return db.writeTransaction(async (tx) => {
    const { used } = await tx.get<{ used: number }>(
      `SELECT (SELECT count(*) FROM sales WHERE customer_id = ?)
            + (SELECT count(*) FROM credit_entries WHERE customer_id = ?)
            + (SELECT count(*) FROM orders WHERE customer_id = ?) AS used`,
      [customerId, customerId, customerId],
    );
    if (used > 0) return false;
    await tx.execute('DELETE FROM customers WHERE id = ?', [customerId]);
    return true;
  });
}

import { currentStaffId, db, shopId } from '../db/database';
import { OLD_DEBT } from '../sales/saleMoney';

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

type Tx = Parameters<Parameters<typeof db.writeTransaction>[0]>[0];
const writeOldDebt = (tx: Tx, customerId: string, amount: number) =>
  tx.execute(
    `INSERT INTO credit_entries (id, shop_id, customer_id, amount, paid_by, staff_id, created_at)
     VALUES (uuid(), ?, ?, ?, ?, ?, strftime('%Y-%m-%d %H:%M:%f', 'now'))`,
    [shopId(), customerId, amount, OLD_DEBT, currentStaffId()],
  );

// Writes in a debt from the shop's paper book, for a client who is in the app
// already or for a new one (saved together: never a client without the debt).
export async function addOldDebt(client: { id: string } | { name: string; phone: string }, amount: number) {
  await db.writeTransaction(async (tx) => {
    let id = 'id' in client ? client.id : '';
    if (!('id' in client)) {
      ({ id } = await tx.get<{ id: string }>('SELECT uuid() AS id'));
      await tx.execute(
        `INSERT INTO customers (id, shop_id, name, phone, created_at)
         VALUES (?, ?, ?, ?, strftime('%Y-%m-%d %H:%M:%f', 'now'))`,
        [id, shopId(), client.name, client.phone || null],
      );
    }
    await writeOldDebt(tx, id, amount);
  });
}

// Fixes a client's old debt to the right amount (0 takes it away). The book is
// never edited, so the difference is saved as one more entry.
export async function setOldDebt(customerId: string, amount: number) {
  await db.writeTransaction(async (tx) => {
    const { now } = await tx.get<{ now: number }>(
      'SELECT COALESCE(SUM(amount), 0) AS now FROM credit_entries WHERE customer_id = ? AND sale_id IS NULL AND paid_by = ?',
      [customerId, OLD_DEBT],
    );
    if (amount !== now) await writeOldDebt(tx, customerId, amount - now);
  });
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

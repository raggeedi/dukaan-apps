import { currentStaffId, db, shopId } from '../db/database';
import { OLD_DEBT } from '../sales/saleMoney';
import { countId } from '../stock/countId';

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
  const all = await db.getAll<{ name: string | null; phone: string | null }>('SELECT name, phone FROM customers WHERE joined_to IS NULL');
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

type Tx = Parameters<Parameters<typeof db.writeTransaction>[0]>[0];
const writeOldDebt = async (tx: Tx, customerId: string, amount: number, id?: string) => {
  const rowId = id ?? (await tx.get<{ id: string }>('SELECT uuid() AS id')).id;
  await tx.execute(
    `INSERT INTO credit_entries (id, shop_id, customer_id, amount, paid_by, staff_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, strftime('%Y-%m-%d %H:%M:%f', 'now'))`,
    [rowId, shopId(), customerId, amount, OLD_DEBT, currentStaffId()],
  );
};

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
// never edited, so the difference is saved as one more entry. Its id is made
// from the client and the old debt entries before it: when two phones with no
// internet both fix it, only the first is kept online, and the difference is
// not taken off twice (like counting stock, see stock/countId.ts).
export async function setOldDebt(customerId: string, amount: number) {
  await db.writeTransaction(async (tx) => {
    const rows = await tx.getAll<{ id: string; amount: number }>(
      'SELECT id, amount FROM credit_entries WHERE customer_id = ? AND sale_id IS NULL AND paid_by = ?',
      [customerId, OLD_DEBT],
    );
    const change = amount - rows.reduce((sum, row) => sum + row.amount, 0);
    if (change !== 0) await writeOldDebt(tx, customerId, change, countId(customerId, rows.map((row) => row.id)));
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
    await tx.execute('DELETE FROM customers WHERE joined_to = ?', [customerId]); // joined into this one: empty rows
    await tx.execute('DELETE FROM customers WHERE id = ?', [customerId]);
    return true;
  });
}

// One person was added twice (two phones with no internet both added them):
// everything of `from` goes to `into`, and `from` is hidden. The row stays, so
// what another phone still sends for it finds its way: the online database puts
// it on `into` (supabase/migrations/20270113000000_join_clients.sql).
export async function joinClients(from: string, into: string) {
  await db.writeTransaction(async (tx) => {
    const rows = await tx.getAll<{ id: string; phone: string | null; joined_to: string | null }>(
      'SELECT id, phone, joined_to FROM customers WHERE id IN (?, ?)',
      [from, into],
    );
    const old = rows.find((c) => c.id === from);
    const stays = rows.find((c) => c.id === into);
    // Another phone joined or deleted one of them meanwhile.
    if (from === into || !old || !stays || old.joined_to || stays.joined_to) throw new Error('These clients can’t be joined.');
    if (!stays.phone && old.phone) await tx.execute('UPDATE customers SET phone = ? WHERE id = ?', [old.phone, into]);
    await tx.execute('UPDATE customers SET joined_to = ? WHERE id = ?', [into, from]);
    await tx.execute('UPDATE customers SET joined_to = ? WHERE joined_to = ?', [into, from]);
    await tx.execute('UPDATE sales SET customer_id = ? WHERE customer_id = ?', [into, from]);
    await tx.execute('UPDATE credit_entries SET customer_id = ? WHERE customer_id = ?', [into, from]);
    await tx.execute('UPDATE orders SET customer_id = ? WHERE customer_id = ?', [into, from]);
  });
}

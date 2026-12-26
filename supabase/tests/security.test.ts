// Database tests: the online database's security rules (Row Level Security,
// triggers and functions), run against a real Postgres with every migration.
// They act like a tampered phone or a direct API call: each test tries
// something the app never does and checks the database refuses it.
// Run: npm run test:db   (needs Postgres, see supabase/tests/README.md)
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, asAdminSql, freshDatabase, id, makeLogin, pool, type Login } from './db';

let ownerA: Login, cashierA: Login, ownerB: Login, admin: Login, stranger: Login;
const shopA = id();
const shopB = id();
const productA = id();
const productB = id();
const customerA = id();
const ownerStaffA = id();
const cashierStaffA = id();

const hasMigration = (prefix: string) =>
  existsSync(join(import.meta.dirname, '..', 'migrations')) &&
  readdirSync(join(import.meta.dirname, '..', 'migrations')).some((f) => f.startsWith(prefix));

// Postgres error codes: 42501 = not allowed (also what RLS raises on insert).
const refused = /row-level security|permission denied|42501|not allowed|Only the|another shop|closed|can't|Not a member/i;

beforeAll(async () => {
  await freshDatabase();
  ownerA = await makeLogin('owner-a');
  cashierA = await makeLogin('cashier-a');
  ownerB = await makeLogin('owner-b');
  admin = await makeLogin('admin');
  stranger = await makeLogin('stranger');
  await asAdminSql('insert into public.app_admins (user_id) values ($1)', [admin.id]);

  // Each owner makes their shop from the app (as themselves, through RLS).
  await as(ownerA, 'insert into shops (id, name, owner_id) values ($1, $2, $3)', [shopA, 'Shop A', ownerA.id]);
  await as(ownerB, 'insert into shops (id, name, owner_id) values ($1, $2, $3)', [shopB, 'Shop B', ownerB.id]);
  await as(admin, 'select admin_approve_shop($1)', [shopA]);
  await as(admin, 'select admin_approve_shop($1)', [shopB]);

  await as(ownerA, `insert into staff (id, shop_id, name, role) values ($1, $2, 'Owner', 'owner')`, [ownerStaffA, shopA]);
  await as(ownerA, `insert into staff (id, shop_id, name, role, email, pin_hash) values ($1, $2, 'Amina', 'cashier', $3, 'secret-hash')`, [
    cashierStaffA,
    shopA,
    cashierA.email,
  ]);
  const [{ join_shop_by_invite }] = await as<{ join_shop_by_invite: string }>(cashierA, 'select join_shop_by_invite()');
  expect(join_shop_by_invite).toBe(shopA);

  await as(ownerA, `insert into products (id, shop_id, name, price, cost_price) values ($1, $2, 'Bread', 1000, 600)`, [productA, shopA]);
  await as(ownerB, `insert into products (id, shop_id, name, price, cost_price) values ($1, $2, 'Soap', 2000, 1500)`, [productB, shopB]);
  await as(ownerA, `insert into customers (id, shop_id, name) values ($1, $2, 'Halima')`, [customerA, shopA]);
});

afterAll(async () => {
  await pool?.end();
});

describe('every table is protected', () => {
  it('has Row Level Security switched on for every table', async () => {
    const rows = await asAdminSql<{ tablename: string }>(
      `select tablename from pg_tables where schemaname = 'public' and not rowsecurity order by 1`,
    );
    expect(rows.map((r) => r.tablename)).toEqual([]);
  });

  it('every view reads with the caller’s rights (security_invoker)', async () => {
    const rows = await asAdminSql<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'v'
         and not coalesce(c.reloptions::text[] @> array['security_invoker=true'], false)`,
    );
    expect(rows.map((r) => r.relname)).toEqual([]);
  });

  it('every "security definer" function fixes its search_path', async () => {
    const rows = await asAdminSql<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosecdef
         and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`,
    );
    expect(rows.map((r) => r.proname)).toEqual([]);
  });
});

describe('someone who is not logged in (the public app key)', () => {
  it('sees no shop data', async () => {
    for (const table of ['shops', 'customers', 'sales', 'credit_entries', 'orders', 'expenses', 'stock_moves', 'staff', 'shop_access']) {
      // Either an empty list or "permission denied" is fine: no rows come out.
      const rows = await as('anon', `select * from ${table}`).catch((e: Error) =>
        /permission denied/.test(e.message) ? [] : Promise.reject(e),
      );
      expect(rows, table).toEqual([]);
    }
  });
  it('cannot add rows', async () => {
    await expect(as('anon', `insert into customers (id, shop_id, name) values ($1, $2, 'x')`, [id(), shopA])).rejects.toThrow(refused);
  });
  it('cannot call the helper or admin functions', async () => {
    for (const fn of ['is_shop_member($1)', 'shop_can_write($1)', 'my_shop_access($1)', 'admin_approve_shop($1)']) {
      await expect(as('anon', `select ${fn}`, [shopA]), fn).rejects.toThrow(/permission denied/);
    }
    await expect(as('anon', 'select * from admin_shops()')).rejects.toThrow(/permission denied/);
  });
});

describe('another shop’s owner', () => {
  it('cannot read shop A', async () => {
    for (const table of ['customers', 'sales', 'credit_entries', 'orders', 'expenses', 'stock_moves', 'product_stock', 'customer_balances']) {
      const rows = await as(ownerB, `select * from ${table} where shop_id = $1`, [shopA]);
      expect(rows, table).toEqual([]);
    }
    expect(await as(ownerB, 'select id from products where shop_id = $1', [shopA])).toEqual([]);
    expect(await as(ownerB, 'select id from shops where id = $1', [shopA])).toEqual([]);
    expect(await as(ownerB, 'select id from staff where shop_id = $1', [shopA])).toEqual([]);
  });
  it('cannot add to, change or delete from shop A', async () => {
    await expect(
      as(ownerB, `insert into customers (id, shop_id, name) values ($1, $2, 'x')`, [id(), shopA]),
    ).rejects.toThrow(refused);
    await expect(
      as(ownerB, `insert into staff (id, shop_id, name, role) values ($1, $2, 'me', 'owner')`, [id(), shopA]),
    ).rejects.toThrow(refused);
    expect(await as(ownerB, `update products set price = 1 where id = $1 returning id`, [productA])).toEqual([]);
    expect(await as(ownerB, `update shops set name = 'hacked' where id = $1 returning id`, [shopA])).toEqual([]);
    expect(await as(ownerB, `delete from customers where id = $1 returning id`, [customerA])).toEqual([]);
  });
  it('cannot point its own rows at shop A’s products or clients', async () => {
    const sale = id();
    await expect(
      as(ownerB, `insert into sales (id, shop_id, customer_id, total, paid_by) values ($1, $2, $3, 0, 'cash')`, [sale, shopB, customerA]),
    ).rejects.toThrow(/another shop/);
    await as(ownerB, `insert into sales (id, shop_id, total, paid_by) values ($1, $2, 0, 'cash')`, [sale, shopB]);
    await expect(
      as(ownerB, `insert into sale_items (id, shop_id, sale_id, product_id, qty, unit_price) values ($1, $2, $3, $4, 1, 1)`, [id(), shopB, sale, productA]),
    ).rejects.toThrow(/another shop/);
  });
  it('cannot join shop A without an invite', async () => {
    const [{ join_shop_by_invite }] = await as<{ join_shop_by_invite: string | null }>(stranger, 'select join_shop_by_invite()');
    expect(join_shop_by_invite).toBeNull();
    await expect(as(stranger, 'select my_shop_access($1)', [shopA])).rejects.toThrow(/Not a member/);
  });
});

describe('a cashier (worker logged in on their own phone)', () => {
  it('reads the shop but never buying prices or PINs', async () => {
    expect(await as(cashierA, 'select id, name, price from products where shop_id = $1', [shopA])).toHaveLength(1);
    await expect(as(cashierA, 'select cost_price from products')).rejects.toThrow(/permission denied/);
    await expect(as(cashierA, 'select * from products')).rejects.toThrow(/permission denied/);
    await expect(as(cashierA, 'select unit_cost from sale_items')).rejects.toThrow(/permission denied/);
    await expect(as(cashierA, 'select pin_hash from staff')).rejects.toThrow(/permission denied/);
  });

  it('can sell, and the sale is stamped with their own name whatever the phone sends', async () => {
    const sale = id();
    await as(cashierA, `insert into sales (id, shop_id, total, paid_by, staff_id) values ($1, $2, 1000, 'cash', $3)`, [sale, shopA, ownerStaffA]);
    const [row] = await as<{ staff_id: string }>(ownerA, 'select staff_id from sales where id = $1', [sale]);
    expect(row.staff_id).toBe(cashierStaffA);
  });

  it("can save a sale that uses up a client's own money (two book entries, one marked)", async () => {
    const sale = id();
    await as(cashierA, `insert into sales (id, shop_id, customer_id, total, paid_by, cash_given, book_change) values ($1, $2, $3, 5500, 'cash', 2000, 3500)`, [
      sale,
      shopA,
      customerA,
    ]);
    // The paid_by word must match src/sales/saleMoney.ts USED_CREDIT.
    await as(cashierA, `insert into credit_entries (id, shop_id, customer_id, amount, sale_id, paid_by) values ($1, $2, $3, 1000, $4, 'usedcredit')`, [
      id(),
      shopA,
      customerA,
      sale,
    ]);
    await as(cashierA, `insert into credit_entries (id, shop_id, customer_id, amount, sale_id) values ($1, $2, $3, 2500, $4)`, [id(), shopA, customerA, sale]);
    const rows = await as<{ n: string }>(ownerA, 'select count(*) as n from credit_entries where sale_id = $1', [sale]);
    expect(Number(rows[0].n)).toBe(2);
  });

  it('cannot write a fake buying price into a sale', async () => {
    const sale = id();
    const item = id();
    await as(cashierA, `insert into sales (id, shop_id, total, paid_by) values ($1, $2, 1000, 'cash')`, [sale, shopA]);
    await as(cashierA, `insert into sale_items (id, shop_id, sale_id, product_id, qty, unit_price, unit_cost) values ($1, $2, $3, $4, 1, 1000, 1)`, [
      item,
      shopA,
      sale,
      productA,
    ]);
    const [row] = await asAdminSql<{ unit_cost: number }>('select unit_cost from sale_items where id = $1', [item]);
    expect(row.unit_cost).toBe(600);
  });

  it('cannot change prices, names or units, only "sold out today"', async () => {
    await expect(as(cashierA, 'update products set price = 1 where id = $1', [productA])).rejects.toThrow(/Only the owner/);
    await expect(as(cashierA, `update products set name = 'x' where id = $1`, [productA])).rejects.toThrow(/Only the owner/);
    await expect(as(cashierA, `update products set archived_at = 'now' where id = $1`, [productA])).rejects.toThrow(/Only the owner/);
    const rows = await as(cashierA, `update products set sold_out_on = '2026-12-20' where id = $1 returning id`, [productA], false);
    expect(rows).toHaveLength(1);
    // A meat shop's "finished", which stays until someone brings it back.
    const finished = await as(cashierA, `update products set sold_out_on = 'finished' where id = $1 returning sold_out_on`, [productA]);
    expect(finished).toEqual([{ sold_out_on: 'finished' }]);
  });

  it('can add a product, but its buying price is left for the owner', async () => {
    const p = id();
    await as(cashierA, `insert into products (id, shop_id, name, price, cost_price) values ($1, $2, 'Milk', 2000, 5)`, [p, shopA]);
    const [row] = await asAdminSql<{ cost_price: number | null }>('select cost_price from products where id = $1', [p]);
    expect(row.cost_price).toBeNull();
  });

  it('cannot rename clients, delete sales, or change the shop', async () => {
    expect(await as(cashierA, `update customers set name = 'x' where id = $1 returning id`, [customerA])).toEqual([]);
    expect(await as(cashierA, `delete from sales where shop_id = $1 returning id`, [shopA])).toEqual([]);
    expect(await as(cashierA, `delete from credit_entries where shop_id = $1 returning id`, [shopA])).toEqual([]);
    expect(await as(cashierA, `update shops set name = 'x' where id = $1 returning id`, [shopA])).toEqual([]);
  });

  it('cannot make themselves owner or add staff', async () => {
    await expect(
      as(cashierA, `insert into staff (id, shop_id, name, role) values ($1, $2, 'Boss', 'owner')`, [id(), shopA]),
    ).rejects.toThrow(refused);
    expect(await as(cashierA, `update staff set role = 'owner' where id = $1 returning id`, [cashierStaffA])).toEqual([]);
    await expect(as(cashierA, `insert into shop_members (shop_id, user_id, role) values ($1, $2, 'owner')`, [shopA, cashierA.id])).rejects.toThrow(
      refused,
    );
  });

  it('can write down money spent but not delete it', async () => {
    const e = id();
    await as(cashierA, `insert into expenses (id, shop_id, amount, note) values ($1, $2, 500, 'gas')`, [e, shopA]);
    expect(await as(cashierA, 'delete from expenses where id = $1 returning id', [e])).toEqual([]);
  });

  it('cannot read costs (salaries, rent, who was paid); the owner can', async () => {
    const e = id();
    await as(ownerA, `insert into expenses (id, shop_id, type, amount, paid_to) values ($1, $2, 'staff', 300000, 'Cabdi')`, [e, shopA]);
    expect(await as(cashierA, 'select * from expenses')).toEqual([]);
    expect(await as(ownerA, 'select paid_to from expenses where id = $1', [e])).toEqual([{ paid_to: 'Cabdi' }]);
  });

  it("cannot read the restaurant's cost types (rent, salaries)", async () => {
    await as(ownerA, `update shops set cost_types = '[{"id":"rent","price":900000}]' where id = $1`, [shopA]);
    await expect(as(cashierA, 'select cost_types from shops where id = $1', [shopA])).rejects.toThrow(/permission denied/);
    expect(await as(cashierA, 'select name from shops where id = $1', [shopA])).toEqual([{ name: 'Shop A' }]);
  });
});

describe('restaurant costs', () => {
  it('the owner saves a cost with all its details and changes it', async () => {
    const e = id();
    await as(
      ownerA,
      `insert into expenses (id, shop_id, type, amount, qty, unit_price, paid_to, paid_by, note, photo)
       values ($1, $2, 'own-camel', 48000, 4, 12000, 'Xaliimo', 'owed', 'lunch', 'data:image/jpeg;base64,AAA')`,
      [e, shopA],
    );
    const rows = await as(ownerA, `update expenses set qty = 4.5, amount = 54000 where id = $1 returning id`, [e], false);
    expect(rows).toHaveLength(1);
  });

  it('refuses a huge receipt photo', async () => {
    await expect(
      as(ownerA, `insert into expenses (id, shop_id, amount, photo) values ($1, $2, 1, $3)`, [id(), shopA, 'x'.repeat(300001)]),
    ).rejects.toThrow(/expenses_photo_small/);
  });

  it('another shop cannot see them', async () => {
    expect(await as(ownerB, `select id from expenses where type = 'own-camel'`)).toEqual([]);
  });
});

describe('joining a shop and leaving it', () => {
  it('needs a confirmed email', async () => {
    const unconfirmed = await makeLogin('fake-worker', false);
    await as(ownerA, `insert into staff (id, shop_id, name, email) values ($1, $2, 'Faisal', $3)`, [id(), shopA, unconfirmed.email]);
    const [{ join_shop_by_invite }] = await as<{ join_shop_by_invite: string | null }>(unconfirmed, 'select join_shop_by_invite()');
    expect(join_shop_by_invite).toBeNull();
    expect(await as(unconfirmed, 'select id from customers')).toEqual([]);
  });

  it('a removed worker loses access at once and cannot join again', async () => {
    const worker = await makeLogin('leaver');
    const staffRow = id();
    await as(ownerA, `insert into staff (id, shop_id, name, email) values ($1, $2, 'Leaver', $3)`, [staffRow, shopA, worker.email]);
    await as(worker, 'select join_shop_by_invite()');
    expect(await as(worker, 'select id from customers')).toHaveLength(1);

    await as(ownerA, 'update staff set removed_at = now() where id = $1', [staffRow]);
    expect(await as(worker, 'select id from customers')).toEqual([]);
    await expect(as(worker, `insert into customers (id, shop_id, name) values ($1, $2, 'x')`, [id(), shopA])).rejects.toThrow(refused);
    const [{ join_shop_by_invite }] = await as<{ join_shop_by_invite: string | null }>(worker, 'select join_shop_by_invite()');
    expect(join_shop_by_invite).toBeNull();
  });

  it('the owner cannot be removed, and nobody can change who owns a shop', async () => {
    await expect(as(ownerA, 'update staff set removed_at = now() where id = $1', [ownerStaffA])).rejects.toThrow(/owner can't be removed/);
    await expect(as(ownerA, 'update shops set owner_id = $1 where id = $2', [ownerB.id, shopA])).rejects.toThrow(/can't be changed/);
  });
});

describe('approval and monthly payment', () => {
  it('a new shop cannot send anything until it is approved', async () => {
    const owner = await makeLogin('new-owner');
    const shop = id();
    // Made the way the app does it: with receipts on from the start.
    await as(owner, 'insert into shops (id, name, owner_id, receipt) values ($1, $2, $3, $4)', [shop, 'New', owner.id, '{"on":true}']);
    await expect(
      as(owner, `insert into products (id, shop_id, name, price) values ($1, $2, 'x', 1)`, [id(), shop]),
    ).rejects.toThrow(refused);
    await as(admin, 'select admin_approve_shop($1)', [shop]);
    await as(owner, `insert into products (id, shop_id, name, price) values ($1, $2, 'x', 1)`, [id(), shop]);
  });

  it('a shop locked for more than 7 days can read but not write', async () => {
    const owner = await makeLogin('late-payer');
    const shop = id();
    await as(owner, 'insert into shops (id, name, owner_id) values ($1, $2, $3)', [shop, 'Late', owner.id]);
    await as(admin, 'select admin_approve_shop($1)', [shop]);
    await as(owner, `insert into customers (id, shop_id, name) values ($1, $2, 'c')`, [id(), shop]);
    await asAdminSql(`update shop_access set paid_until = now() - interval '8 days' where shop_id = $1`, [shop]);
    expect(await as(owner, 'select id from customers where shop_id = $1', [shop])).toHaveLength(1);
    await expect(as(owner, `insert into customers (id, shop_id, name) values ($1, $2, 'd')`, [id(), shop])).rejects.toThrow(refused);
    // Paying opens it again.
    await as(admin, 'select admin_add_month($1)', [shop]);
    await as(owner, `insert into customers (id, shop_id, name) values ($1, $2, 'd')`, [id(), shop]);
  });

  it('shops cannot approve themselves', async () => {
    await expect(as(ownerA, 'select admin_add_month($1)', [shopA])).rejects.toThrow(/Only the/);
    await expect(as(ownerA, 'select * from admin_shops()')).rejects.toThrow(/Only the/);
    await expect(as(ownerA, `select admin_set_password($1, 'newpass1')`, [ownerB.email])).rejects.toThrow(/Only the/);
    expect(await as(ownerA, 'update shop_access set paid_until = now() + interval \'10 years\' returning shop_id')).toEqual([]);
    await expect(as(ownerA, 'insert into app_admins (user_id) values ($1)', [ownerA.id])).rejects.toThrow(refused);
  });

  it('the admin sees every shop and can set a new password', async () => {
    const shops = await as<{ shop_id: string; owner_email: string }>(admin, 'select * from admin_shops()');
    expect(shops.find((s) => s.shop_id === shopA)?.owner_email).toBe(ownerA.email);
    await as(admin, `select admin_set_password($1, 'newpass1')`, [stranger.email]);
    const [row] = await asAdminSql<{ ok: boolean }>(
      `select encrypted_password = extensions.crypt('newpass1', encrypted_password) as ok from auth.users where id = $1`,
      [stranger.id],
    );
    expect(row.ok).toBe(true);
  });
});

describe('pay-later orders', () => {
  const order = id();
  const item = id();

  beforeAll(async () => {
    await as(cashierA, `insert into orders (id, shop_id, kind, label) values ($1, $2, 'table', 'Table 4')`, [order, shopA]);
    await as(cashierA, `insert into order_items (id, shop_id, order_id, product_id, qty, unit_price) values ($1, $2, $3, $4, 0.5, 1000)`, [
      item,
      shopA,
      order,
      productA,
    ]);
  });

  it('a worker can change an open order', async () => {
    await as(cashierA, `update order_items set removed_at = now(), removed_reason = 'changed' where id = $1`, [item], false);
    await as(cashierA, `insert into order_items (id, shop_id, order_id, product_id, qty, unit_price) values ($1, $2, $3, $4, 1, 1000)`, [
      id(),
      shopA,
      order,
      productA,
    ], false);
  });

  it('a dish taken off must say why', async () => {
    await expect(as(cashierA, `update order_items set removed_at = now() where id = $1`, [item])).rejects.toThrow(/removed_has_reason/);
  });

  it('once paid, a worker cannot take dishes off or add to it', async () => {
    await as(cashierA, `update orders set status = 'paid', closed_at = now() where id = $1`, [order]);
    await expect(
      as(cashierA, `update order_items set removed_at = now(), removed_reason = 'mistake' where id = $1`, [item]),
    ).rejects.toThrow(/closed/);
    await expect(as(cashierA, 'delete from order_items where id = $1', [item])).rejects.toThrow(/closed/);
    await expect(
      as(cashierA, `insert into order_items (id, shop_id, order_id, product_id, qty, unit_price) values ($1, $2, $3, $4, 1, 1000)`, [
        id(),
        shopA,
        order,
        productA,
      ]),
    ).rejects.toThrow(/closed/);
  });

  // Added by the "closed orders stay closed" migration (deep check, 20 Dec 2026).
  it.skipIf(!hasMigration('20270105'))('once paid, a worker cannot open it again', async () => {
    await expect(as(cashierA, `update orders set status = 'open' where id = $1`, [order])).rejects.toThrow(/closed/);
  });

  it('the owner can still change a closed order', async () => {
    const rows = await as(ownerA, `update orders set cancel_note = 'fixed' where id = $1 returning id`, [order], false);
    expect(rows).toHaveLength(1);
  });

  it('another shop cannot see or touch the order', async () => {
    expect(await as(ownerB, 'select id from orders where id = $1', [order])).toEqual([]);
    expect(await as(ownerB, 'select id from order_items where order_id = $1', [order])).toEqual([]);
    expect(await as(ownerB, `update orders set status = 'open' where id = $1 returning id`, [order])).toEqual([]);
  });
});

describe('error reports from phones', () => {
  const report = (who: Login | 'anon', message: string, shop: string | null = null) =>
    as(who, `select report_app_error('crash', $1, 'at SellScreen', 'v1', '/', 'Chrome', $2, now(), 1)`, [message, shop]);

  it('any phone can send one, logged in or not', async () => {
    await report('anon', 'Anon crash');
    await report(cashierA, 'Cashier crash', shopA);
    const rows = await as<{ message: string; shop_name: string | null }>(admin, 'select * from admin_app_errors(7)');
    expect(rows.find((r) => r.message === 'Cashier crash')?.shop_name).toBe('Shop A');
    expect(rows.find((r) => r.message === 'Anon crash')).toBeTruthy();
  });

  it('a phone cannot pin its error on another shop', async () => {
    await report(ownerB, 'Wrong shop', shopA);
    const rows = await as<{ message: string; shop_id: string | null }>(admin, 'select * from admin_app_errors(7)');
    expect(rows.find((r) => r.message === 'Wrong shop')?.shop_id).toBeNull();
  });

  it('nobody but the admin can read them, and nobody can change them', async () => {
    await expect(as(ownerA, 'select * from app_errors')).rejects.toThrow(/permission denied/);
    await expect(as('anon', 'select * from app_errors')).rejects.toThrow(/permission denied/);
    await expect(as(ownerA, 'select * from admin_app_errors(7)')).rejects.toThrow(/Only the/);
    await expect(as('anon', 'select * from admin_app_errors(7)')).rejects.toThrow(/permission denied/);
    await expect(as(ownerA, 'delete from app_errors')).rejects.toThrow(/permission denied/);
  });

  it('long texts are cut short, and one login cannot flood the list', async () => {
    const flooder = await makeLogin('flooder');
    await report(flooder, 'x'.repeat(5000));
    const [row] = await asAdminSql<{ n: number }>('select length(message) as n from app_errors where user_id = $1', [flooder.id]);
    expect(row.n).toBe(1000);
    for (let i = 0; i < 120; i++) await report(flooder, `flood ${i}`);
    const [count] = await asAdminSql<{ n: string }>('select count(*) as n from app_errors where user_id = $1', [flooder.id]);
    expect(Number(count.n)).toBe(100);
  });
});

describe('cancelling a sale', () => {
  const sale = id();
  const add = (who: Login, extra: string, values: unknown[], shop = shopA) =>
    as(who, `insert into sales (id, shop_id, total, paid_by${extra ? `, ${extra}` : ''}) values (${[id(), shop, ...values].map((_, i) => `$${i + 1}`).join(', ')})`, [id(), shop, ...values]);

  beforeAll(async () => {
    await as(cashierA, `insert into sales (id, shop_id, total, paid_by) values ($1, $2, 2000, 'cash')`, [sale, shopA]);
    await as(cashierA, `insert into sale_items (id, shop_id, sale_id, product_id, qty, unit_price) values ($1, $2, $3, $4, 2, 1000)`, [id(), shopA, sale, productA]);
  });

  it('a worker cannot, not even with a tampered phone', async () => {
    await expect(add(cashierA, 'returns_sale_id, return_reason', [-2000, 'cash', sale, 'mistake'])).rejects.toThrow(refused);
    await expect(add(cashierA, '', [-2000, 'cash'])).rejects.toThrow(/sales_total_check/);
    await expect(
      as(cashierA, `insert into sale_items (id, shop_id, sale_id, product_id, qty, unit_price) values ($1, $2, $3, $4, -1, 1000)`, [id(), shopA, sale, productA]),
    ).rejects.toThrow(refused);
  });

  it('a worker may ask, in their own name, and change nothing else', async () => {
    await as(cashierA, `update sales set cancel_asked_at = now(), cancel_note = 'twice', cancel_asked_by = $2 where id = $1`, [sale, ownerStaffA]);
    const [row] = await asAdminSql<{ cancel_asked_by: string; total: number }>('select cancel_asked_by, total from sales where id = $1', [sale]);
    expect(row).toEqual({ cancel_asked_by: cashierStaffA, total: 2000 });
    for (const change of ['total = 1', "paid_by = 'momo'", 'staff_id = null', "cancel_answer = 'yes'", "created_at = '2020-01-01'", `returns_sale_id = '${sale}'`])
      await expect(as(cashierA, `update sales set ${change} where id = $1`, [sale]), change).rejects.toThrow(refused);
  });

  it('the owner can, only for a sale of their own shop', async () => {
    await expect(add(ownerB, 'returns_sale_id, return_reason', [-2000, 'cash', sale, 'mistake'], shopB)).rejects.toThrow(refused);
    await expect(as(ownerB, `update sales set cancel_answer = 'no' where id = $1 returning id`, [sale])).resolves.toEqual([]);
    await add(ownerA, 'returns_sale_id, return_reason', [-2000, 'cash', sale, 'mistake']);
  });
});

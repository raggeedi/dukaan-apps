// Barcode names shared between shops: what other shops get, and what they must
// never get. Run: npm run test:db
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BARCODE_CASES } from '../../src/lib/barcodeCases';
import { as, asAdminSql, freshDatabase, id, makeLogin, pool, type Login } from './db';

const COLA = '5449000000996';
const COLA_KEY = '05449000000996';
type Name = { barcode: string; name: string | null; changed_at: string };

let owners: Login[], admin: Login, stranger: Login;
const shops = [id(), id(), id()];

beforeAll(async () => {
  await freshDatabase();
  admin = await makeLogin('admin');
  stranger = await makeLogin('stranger');
  await asAdminSql('insert into public.app_admins (user_id) values ($1)', [admin.id]);
  owners = [];
  for (const [i, shop] of shops.entries()) {
    const owner = await makeLogin(`owner-${i}`);
    owners.push(owner);
    await as(owner, 'insert into shops (id, name, owner_id) values ($1, $2, $3)', [shop, `Shop ${i}`, owner.id]);
    await as(admin, 'select admin_approve_shop($1)', [shop]);
  }
});
beforeEach(async () => {
  await asAdminSql('delete from products');
  await asAdminSql('delete from shared_barcodes');
});
afterAll(async () => {
  await pool?.end();
});

async function add(shop: number, name: string, barcode: string | null) {
  const product = id();
  await as(owners[shop], 'insert into products (id, shop_id, name, barcode, price) values ($1, $2, $3, $4, 100)', [product, shops[shop], name, barcode]);
  return product;
}
// What a phone downloads (the list waits 30 seconds before it gives a change).
async function names(who: Login = owners[2], since: string | null = null, after = '') {
  await asAdminSql(`update shared_barcodes set changed_at = changed_at - interval '1 minute' where changed_at > now() - interval '30 seconds'`);
  return as<Name>(who, 'select barcode, name, changed_at::text from shared_barcode_names($1, $2)', [since, after]);
}
const nameOf = async (key = COLA_KEY) => (await names()).find((r) => r.barcode === key)?.name;

it('the phone and the database agree which barcodes are shared', async () => {
  for (const [code, key, why] of BARCODE_CASES) {
    const [row] = await asAdminSql<{ key: string | null }>('select shared_barcode_key($1) as key', [code]);
    expect(row.key, why).toBe(key);
  }
});

describe('names other shops get', () => {
  it('one shop names a barcode, another shop gets the name and nothing else', async () => {
    await add(0, ' Coca  Cola 500ml ', COLA);
    const rows = await as<Record<string, unknown>>(owners[1], `select * from shared_barcode_names()`);
    expect(rows).toEqual([]); // not in the first 30 seconds
    await names();
    const [row] = await as<Record<string, unknown>>(owners[1], `select * from shared_barcode_names()`);
    expect(Object.keys(row).sort()).toEqual(['barcode', 'changed_at', 'name']);
    expect(row).toMatchObject({ barcode: COLA_KEY, name: 'Coca Cola 500ml' });
  });

  it('the name most shops use wins, then the oldest', async () => {
    await add(0, 'Koka', COLA);
    await add(1, 'Coca Cola', COLA);
    expect(await nameOf()).toBe('Koka');
    await add(2, 'coca cola', COLA);
    expect(await nameOf()).toBe('Coca Cola');
  });

  it('one shop cannot win by adding the product many times', async () => {
    await add(0, 'Coca Cola', COLA);
    for (let i = 0; i < 3; i++) await add(1, 'Wrong', COLA);
    expect(await nameOf()).toBe('Coca Cola');
  });

  it('12 and 13 digits are the same packet', async () => {
    await add(0, 'Tissue', '036000291452');
    await add(1, 'tissue', '0036000291452');
    const [row] = await asAdminSql('select barcode, shops from shared_barcodes');
    expect(row).toEqual({ barcode: '00036000291452', shops: 2 });
  });

  it('a renamed or deleted product changes the shared name, a new price does not', async () => {
    const product = await add(0, 'Kola', COLA);
    const [first] = await names();
    await as(owners[0], 'update products set price = 200 where id = $1', [product]);
    expect(await names(owners[1], first.changed_at, first.barcode)).toEqual([]);
    await as(owners[0], `update products set name = 'Coca Cola' where id = $1`, [product]);
    const [second] = await names(owners[1], first.changed_at, first.barcode);
    expect(second.name).toBe('Coca Cola');
    // How the app deletes a product.
    await as(owners[0], 'update products set archived_at = now(), barcode = null where id = $1', [product]);
    const [third] = await names(owners[1], second.changed_at, second.barcode);
    expect(third).toMatchObject({ barcode: COLA_KEY, name: null });
  });

  it('does not share own labels, phone numbers, links or plain numbers', async () => {
    await add(0, 'My own label', '2000000000008');
    await add(0, 'No barcode', null);
    for (const bad of ['Call 0634123456', 'www.shop.com', '12345', 'x']) await add(0, bad, COLA);
    expect((await names()).filter((r) => r.name)).toEqual([]);
  });

  it('comes down in pages of 1,000 with none missed', async () => {
    await asAdminSql(`insert into shared_barcodes (barcode, name, changed_at) select lpad(g::text, 14, '0'), 'P' || g, now() - interval '1 hour' from generate_series(1, 1500) g`);
    const one = await names();
    const last = one[one.length - 1];
    const two = await names(owners[2], last.changed_at, last.barcode);
    expect([one.length, two.length]).toEqual([1000, 500]);
    expect(new Set([...one, ...two].map((r) => r.barcode)).size).toBe(1500);
  });

  it('a problem with the shared list never stops a shop from saving', async () => {
    await asAdminSql('alter table shared_barcodes rename to shared_barcodes_x');
    try {
      const product = await add(0, 'Coca Cola', COLA);
      expect(await as(owners[0], 'select id from products where id = $1', [product])).toHaveLength(1);
    } finally {
      await asAdminSql('alter table shared_barcodes_x rename to shared_barcodes');
    }
  });
});

describe('who may do what', () => {
  it('only people in a shop read the list, and nobody touches the table', async () => {
    await expect(as('anon', 'select * from shared_barcode_names()')).rejects.toThrow(/permission denied/);
    await expect(as(stranger, 'select * from shared_barcode_names()')).rejects.toThrow(/Not a member/);
    for (const sql of ['select * from shared_barcodes', 'delete from shared_barcodes', `select refresh_shared_barcode('${COLA_KEY}')`]) {
      await expect(as(owners[0], sql), sql).rejects.toThrow(/permission denied/);
    }
  });

  it('only the admin corrects or hides a name', async () => {
    await expect(as(owners[0], 'select * from admin_barcode_names()')).rejects.toThrow(/Only the/);
    await expect(as(owners[0], `select admin_set_barcode_name($1, 'x', false)`, [COLA_KEY])).rejects.toThrow(/Only the/);
    await expect(as('anon', 'select * from admin_barcode_names()')).rejects.toThrow(/permission denied/);

    await add(0, 'Rude name', COLA);
    await as(admin, `select admin_set_barcode_name($1, '', true)`, [COLA_KEY]);
    expect(await nameOf()).toBeNull();
    await add(1, 'Rude name', COLA); // still hidden when another shop uses it
    expect(await nameOf()).toBeNull();
    await as(admin, `select admin_set_barcode_name($1, 'Coca Cola', false)`, [COLA_KEY]);
    expect(await nameOf()).toBe('Coca Cola');
    const rows = await as(admin, `select name, shop_name, shops, fixed, hidden from admin_barcode_names('COLA')`);
    expect(rows).toEqual([{ name: 'Coca Cola', shop_name: 'Rude name', shops: 2, fixed: true, hidden: false }]);
  });
});

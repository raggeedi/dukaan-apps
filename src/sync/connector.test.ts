import { describe, expect, it, vi } from 'vitest';

// A pretend Supabase that writes down when each update starts and ends. An
// update takes a little while, like over a real connection.
let loggedIn = 'me';
const log: string[] = [];
const sent: { table: string; id: string; data: Record<string, unknown> }[] = [];
const fakeSupabase = {
  auth: { getSession: async () => ({ data: { session: { access_token: 'x', user: { id: loggedIn } } } }) },
  from: (table: string) => ({
    update: (data: Record<string, unknown>) => ({
      eq: async (_col: string, id: string) => {
        log.push(`start ${table}/${id}`);
        await new Promise((r) => setTimeout(r, table === 'orders' ? 1 : 20));
        log.push(`end ${table}/${id}`);
        sent.push({ table, id, data });
        return { error: null, data, count: 1 };
      },
    }),
  }),
};
vi.mock('./supabase', () => ({ supabase: fakeSupabase, POWERSYNC_URL: 'https://ps' }));
vi.mock('../db/database', () => ({ db: {}, LOCAL_SHOP_ID: 'local', shopId: () => 'shop', isOtherLogin: (id: string) => id !== 'me' }));
vi.mock('../access/access', () => ({ currentAccess: () => ({ kind: 'active' }), refreshAccess: async () => true }));
vi.mock('@powersync/web', () => ({ UpdateType: { PUT: 'PUT', PATCH: 'PATCH', DELETE: 'DELETE' } }));
const { SupabaseConnector } = await import('./connector');

const edit = (table: string, id: string, opData: Record<string, unknown>) => ({ op: 'PATCH', table, id, opData });

describe('sending changes up', () => {
  it('closes a cancelled order only after its dishes are crossed out', async () => {
    // What cancelOrder writes: every dish crossed out, then the order closed.
    const crud = [
      edit('order_items', 'a', { removed_reason: 'cooked' }),
      edit('order_items', 'b', { removed_reason: 'cooked' }),
      edit('orders', 'o', { status: 'cancelled' }),
    ];
    const complete = vi.fn();
    const database = { getNextCrudTransaction: async () => ({ crud, complete }) };
    await new SupabaseConnector().uploadData(database as never);
    const orderStart = log.indexOf('start orders/o');
    expect(orderStart).toBeGreaterThan(log.indexOf('end order_items/a'));
    expect(orderStart).toBeGreaterThan(log.indexOf('end order_items/b'));
    expect(complete).toHaveBeenCalled();
  });

  it("keeps the changes on the phone while another person's login is on it", async () => {
    loggedIn = 'someone else';
    const complete = vi.fn();
    const before = sent.length;
    const database = { getNextCrudTransaction: async () => ({ crud: [edit('products', 'p', { price: 500 })], complete }) };
    await expect(new SupabaseConnector().uploadData(database as never)).rejects.toThrow(/Log in again/);
    expect([sent.length, complete.mock.calls.length]).toEqual([before, 0]);
    expect(await new SupabaseConnector().fetchCredentials()).toBeNull();
    loggedIn = 'me';
  });

  it("sends the restaurant's cost types up with the shop's settings", async () => {
    const crud = [edit('shops', 'local', { cost_types: '[{"id":"rent","price":900000}]' })];
    const database = { getNextCrudTransaction: async () => ({ crud, complete: vi.fn() }) };
    await new SupabaseConnector().uploadData(database as never);
    expect(sent.at(-1)).toEqual({ table: 'shops', id: 'shop', data: { cost_types: '[{"id":"rent","price":900000}]' } });
  });
});

// Sync tests: the phone's database, PowerSync's sync rules and the online
// database must agree on every table and column. If they drift apart, a
// phone's changes can't go up (or a column never comes down), which is the
// kind of bug that only shows up in a shop. Run: npm run test:db
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SHOP_SETTINGS } from '../../src/sync/shopSettings';
import { asAdminSql, freshDatabase, pool } from './db';

// Read the phone's table list (src/db/schema.ts) without loading PowerSync
// itself, which needs a browser: these stand-ins just remember the columns.
vi.mock('@powersync/web', () => {
  const type = (name: string) => ({ type: name });
  class Table {
    columns: Record<string, unknown>;
    localOnly: boolean;
    constructor(columns: Record<string, unknown>, options?: { localOnly?: boolean }) {
      this.columns = columns;
      this.localOnly = options?.localOnly ?? false;
    }
  }
  class Schema {
    tables: Record<string, Table>;
    constructor(tables: Record<string, Table>) {
      // Tables that only live on the phone (barcode_names) are not synced.
      this.tables = Object.fromEntries(Object.entries(tables).filter(([, t]) => !t.localOnly));
    }
  }
  return { Table, Schema, column: { text: type('text'), integer: type('integer'), real: type('real') } };
});
const { AppSchema } = (await import('../../src/db/schema')) as unknown as {
  AppSchema: { tables: Record<string, { columns: Record<string, unknown> }> };
};

const syncConfig = readFileSync(join(import.meta.dirname, '..', '..', 'powersync', 'sync-config.yaml'), 'utf8');
const streamQueries = (stream: string) => {
  const part = syncConfig.split(/\n  (?=\w+:\n)/).find((s) => s.trimStart().startsWith(`${stream}:`)) ?? '';
  return [...part.matchAll(/^\s+- (SELECT .+)$/gm)].map((m) => m[1]);
};

let cloudColumns: Record<string, Set<string>> = {};

beforeAll(async () => {
  await freshDatabase();
  const rows = await asAdminSql<{ table_name: string; column_name: string }>(
    `select table_name, column_name from information_schema.columns where table_schema = 'public'`,
  );
  cloudColumns = {};
  for (const r of rows) (cloudColumns[r.table_name] ??= new Set()).add(r.column_name);
});

afterAll(async () => {
  await pool?.end();
});

describe('the phone and the online database match', () => {
  it('every phone table exists online', () => {
    const missing = Object.keys(AppSchema.tables).filter((t) => !cloudColumns[t]);
    expect(missing).toEqual([]);
  });

  it('every phone column exists online (or the phone’s changes cannot go up)', () => {
    const missing: string[] = [];
    for (const [table, def] of Object.entries(AppSchema.tables)) {
      for (const column of Object.keys(def.columns)) {
        if (!cloudColumns[table]?.has(column)) missing.push(`${table}.${column}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

describe('the shop row', () => {
  it('sends up every column the phone can change', () => {
    const columns = Object.keys(AppSchema.tables.shops.columns).filter((c) => c !== 'created_at');
    expect([...SHOP_SETTINGS].sort()).toEqual(columns.sort());
  });
});

describe('PowerSync sync rules', () => {
  it('has both streams', () => {
    expect(streamQueries('owner_shop').length).toBeGreaterThan(5);
    expect(streamQueries('cashier_shop').length).toBe(streamQueries('owner_shop').length);
  });

  it('every query runs on the online database', async () => {
    for (const query of [...streamQueries('owner_shop'), ...streamQueries('cashier_shop')]) {
      const sql = query.replace(/auth\.user_id\(\)/g, `'00000000-0000-0000-0000-000000000000'::uuid`);
      await expect(asAdminSql(sql), query).resolves.toBeDefined();
    }
  });

  it('sends every table the phone has, to owners and to workers', () => {
    for (const stream of ['owner_shop', 'cashier_shop']) {
      const tables = streamQueries(stream).map((q) => q.match(/ FROM (\w+) WHERE/)![1]);
      expect(tables.sort(), stream).toEqual(Object.keys(AppSchema.tables).sort());
    }
  });

  it('never sends buying prices or PINs to a worker’s phone', () => {
    for (const query of streamQueries('cashier_shop')) {
      const table = query.match(/ FROM (\w+) WHERE/)![1];
      if (['products', 'sale_items', 'staff'].includes(table)) expect(query, table).not.toMatch(/SELECT \*/);
      expect(query).not.toMatch(/cost_price|unit_cost|pin_hash/);
    }
  });

  it('sends a worker only the amount and time of costs paid in cash', () => {
    const query = streamQueries('cashier_shop').find((q) => / FROM expenses /.test(q))!;
    expect(query).toMatch(/^SELECT id, shop_id, amount, paid_by, paid_at, created_at FROM expenses WHERE paid_by = 'cash' AND /);
    expect(streamQueries('cashier_shop').join()).not.toMatch(/cost_types/);
  });
});

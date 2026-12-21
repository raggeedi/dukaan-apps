// The one-time fix for a database where keep_removed_staff never ran and
// pay_later_orders stopped half-way (login said: column "removed_at" does not
// exist). Checks it brings such a database up to date, that login works after
// it, and that it is safe to run again or on a database that is already fine.
// Run: npm run test:db   (needs Postgres, see supabase/tests/README.md)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres';
const here = import.meta.dirname;
const migrationsDir = join(here, '..', 'migrations');
const fix = readFileSync(join(here, '..', 'fixes', '20261221_fix_removed_at_login.sql'), 'utf8');
const pools: pg.Pool[] = [];

async function database(name: string, skip: string[], extra = '') {
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`drop database if exists ${name} with (force)`);
  await admin.query(`create database ${name}`);
  await admin.end();
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: url.toString(), max: 2 });
  pools.push(pool);
  await pool.query(readFileSync(join(here, 'supabase-stub.sql'), 'utf8'));
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    if (skip.some((prefix) => file.startsWith(prefix))) continue;
    if (file.startsWith('20270102') && extra) await pool.query(extra);
    await pool.query(readFileSync(join(migrationsDir, file), 'utf8'));
  }
  return pool;
}

async function joinAsWorker(pool: pg.Pool) {
  const { rows } = await pool.query(
    "insert into auth.users (email, email_confirmed_at) values ('worker@fix.test', now()) returning id",
  );
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: rows[0].id, email: 'worker@fix.test', role: 'authenticated' }),
    ]);
    await client.query('set local role authenticated');
    return await client.query('select public.join_shop_by_invite()');
  } finally {
    await client.query('rollback');
    client.release();
  }
}

const missing = async (pool: pg.Pool) => {
  // Several statements give one result each; the last one is the check.
  const results = (await pool.query(fix)) as unknown as pg.QueryResult[];
  const checks = results[results.length - 1].rows as { what: string; result: string }[];
  expect(checks.length).toBe(8);
  return checks.filter((r) => r.result !== 'ok');
};

afterAll(async () => {
  await Promise.all(pools.map((p) => p.end()));
});

describe('fix: removed_at missing after a skipped migration', () => {
  it('repairs a database that skipped keep_removed_staff and pay_later_orders', async () => {
    const pool = await database('dukaan_fix_broken', ['20270101', '20270103'], 'alter table public.orders add column label text');
    await expect(joinAsWorker(pool)).rejects.toThrow(/column "removed_at" does not exist/);

    await pool.query(fix);
    expect(await missing(pool)).toEqual([]); // and a second run is fine too
    await expect(joinAsWorker(pool)).resolves.toBeTruthy();
  });

  it('changes nothing harmful on a database that already has every migration', async () => {
    const pool = await database('dukaan_fix_complete', []);
    expect(await missing(pool)).toEqual([]);
    await expect(joinAsWorker(pool)).resolves.toBeTruthy();
  });
});

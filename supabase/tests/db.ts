// Helpers for the database tests: a fresh Postgres database with every
// migration, and a way to run SQL as a given login (like Supabase does).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres';
const TEST_DB = 'dukaan_test';
const here = import.meta.dirname;
const migrationsDir = join(here, '..', 'migrations');

export let pool: pg.Pool;

// Drops and makes the test database, then runs the Supabase stand-in and
// every migration in order, exactly as they are pasted into Supabase.
export async function freshDatabase() {
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`drop database if exists ${TEST_DB} with (force)`);
  await admin.query(`create database ${TEST_DB}`);
  await admin.end();
  const url = new URL(ADMIN_URL);
  url.pathname = `/${TEST_DB}`;
  pool = new pg.Pool({ connectionString: url.toString(), max: 4 });
  await pool.query(readFileSync(join(here, 'supabase-stub.sql'), 'utf8'));
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    try {
      await pool.query(readFileSync(join(migrationsDir, file), 'utf8'));
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`);
    }
  }
}

export type Login = { id: string; email: string };

// Makes a login (a row in auth.users), confirmed unless asked otherwise.
export async function makeLogin(name: string, confirmed = true): Promise<Login> {
  const email = `${name}-${randomUUID().slice(0, 8)}@test.local`;
  const { rows } = await pool.query(
    'insert into auth.users (email, email_confirmed_at) values ($1, $2) returning id',
    [email, confirmed ? new Date() : null],
  );
  return { id: rows[0].id, email };
}

// Runs SQL the way a phone's request reaches Supabase: as the
// "authenticated" role with that login's token, or as "anon" with none.
// Everything is rolled back unless keep is true, so tests don't affect each other.
export async function as<T = Record<string, unknown>>(
  who: Login | 'anon',
  sql: string,
  params: unknown[] = [],
  keep = true,
): Promise<T[]> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    if (who === 'anon') {
      await client.query('set local role anon');
    } else {
      await client.query('set local role authenticated');
      await client.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: who.id, email: who.email, role: 'authenticated' }),
      ]);
    }
    const { rows } = await client.query(sql, params);
    await client.query(keep ? 'commit' : 'rollback');
    return rows as T[];
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

// Runs SQL as the database owner (like the Supabase SQL editor).
export async function asAdminSql<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const { rows } = await pool.query(sql, params);
  return rows as T[];
}

export const id = () => randomUUID();

// Pretend phones for the database tests. Each phone has its own SQLite
// database with the app's tables, writes down every change like PowerSync
// does, sends them up with the app's real SupabaseConnector to the real
// Postgres (as that phone's login, so every security rule applies), and
// downloads what powersync/sync-config.yaml gives that login.
//
// The tests run the app's own functions (saveOrder, saveSale ...) on them:
// call use(phone) first, then the function, like picking that phone up.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { AppSchema } from '../../src/db/schema';
import { asAdminSql, pool, type Login } from './db';

type Row = Record<string, unknown>;
type Op = { op: 'PUT' | 'PATCH' | 'DELETE'; table: string; id: string; opData?: Row };

// (Not the tables that stay on the phone.)
const TABLES = AppSchema.tables.filter((t) => !t.localOnly).map((t) => ({
  name: t.name,
  cols: t.columns.map((c) => ({ name: c.name, type: String(c.type ?? 'TEXT').toUpperCase() })),
}));

export type Phone = {
  name: string;
  login: Login;
  role: 'owner' | 'cashier';
  staffId: string;
  sqlite: DatabaseSync;
  queue: Op[][]; // changes not sent yet, one list per transaction
  storage: Map<string, string>; // the phone's localStorage
};

export function makePhone(name: string, login: Login, role: Phone['role'], staffId: string, shop: string): Phone {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.function('uuid', { deterministic: false }, () => randomUUID());
  sqlite.exec('CREATE TABLE ps_crud (id INTEGER PRIMARY KEY AUTOINCREMENT, tx_id INTEGER, data TEXT)'); // PowerSync's own queue
  sqlite.exec('CREATE TABLE changes (n INTEGER PRIMARY KEY, op TEXT, tbl TEXT, id TEXT, old TEXT, new TEXT)');
  for (const { name: table, cols } of TABLES) {
    sqlite.exec(`CREATE TABLE ${table} (id TEXT PRIMARY KEY, ${cols.map((c) => `${c.name} ${c.type}`).join(', ')})`);
    const json = (row: string) => `json_object(${cols.map((c) => `'${c.name}', ${row}.${c.name}`).join(', ')})`;
    sqlite.exec(`CREATE TRIGGER ${table}_i AFTER INSERT ON ${table} BEGIN INSERT INTO changes (op, tbl, id, new) VALUES ('PUT', '${table}', NEW.id, ${json('NEW')}); END`);
    sqlite.exec(`CREATE TRIGGER ${table}_u AFTER UPDATE ON ${table} BEGIN INSERT INTO changes (op, tbl, id, old, new) VALUES ('PATCH', '${table}', NEW.id, ${json('OLD')}, ${json('NEW')}); END`);
    sqlite.exec(`CREATE TRIGGER ${table}_d AFTER DELETE ON ${table} BEGIN INSERT INTO changes (op, tbl, id) VALUES ('DELETE', '${table}', OLD.id); END`);
  }
  return { name, login, role, staffId, sqlite, queue: [], storage: new Map([['dukaan.shopId', shop], ['dukaan.role', role]]) };
}

let current: Phone;
export const phoneInHand = () => current;
export function use(phone: Phone) {
  current = phone;
  globalThis.localStorage = {
    getItem: (k: string) => phone.storage.get(k) ?? null,
    setItem: (k: string, v: string) => void phone.storage.set(k, String(v)),
    removeItem: (k: string) => void phone.storage.delete(k),
  } as unknown as Storage;
}

// ---------- The phone's database, with the functions the app uses ----------

const all = <T>(sql: string, params: unknown[] = []) => current.sqlite.prepare(sql).all(...(params as SQLInputValue[])) as T[];
const tx = {
  execute: async (sql: string, params: unknown[] = []) => void current.sqlite.prepare(sql).run(...(params as SQLInputValue[])),
  getAll: async <T>(sql: string, params?: unknown[]) => all<T>(sql, params),
  getOptional: async <T>(sql: string, params?: unknown[]) => all<T>(sql, params)[0] ?? null,
  get: async <T>(sql: string, params?: unknown[]) => {
    const row = all<T>(sql, params)[0];
    if (!row) throw new Error('No row');
    return row;
  },
};
async function writeTransaction<T>(work: (t: typeof tx) => Promise<T>): Promise<T> {
  const phone = current;
  phone.sqlite.exec('BEGIN');
  let result: T;
  try {
    result = await work(tx);
  } catch (error) {
    phone.sqlite.exec('ROLLBACK');
    throw error;
  }
  const changes = all<{ op: Op['op']; tbl: string; id: string; old: string | null; new: string | null }>('SELECT * FROM changes ORDER BY n');
  phone.sqlite.exec('DELETE FROM changes; COMMIT');
  const ops: Op[] = [];
  for (const c of changes) {
    const now = c.new ? (JSON.parse(c.new) as Row) : {};
    const old = c.old ? (JSON.parse(c.old) as Row) : {};
    // Like PowerSync: a new row's filled-in columns, or an edit's changed ones.
    const opData = Object.fromEntries(Object.entries(now).filter(([k, v]) => (c.op === 'PUT' ? v !== null : v !== old[k])));
    if (c.op === 'PATCH' && Object.keys(opData).length === 0) continue;
    ops.push({ op: c.op, table: c.tbl, id: c.id, ...(c.op === 'DELETE' ? {} : { opData }) });
  }
  if (ops.length) phone.queue.push(ops);
  for (const { op, table, id, opData } of ops) all('INSERT INTO ps_crud (tx_id, data) VALUES (?, ?)', [phone.queue.length, JSON.stringify({ op, type: table, id, data: opData })]);
  return result;
}
export const phoneDb = {
  ...tx,
  execute: (sql: string, params?: unknown[]) => writeTransaction((t) => t.execute(sql, params)),
  writeTransaction,
};
// useQuery without React: the answer right now.
export const useQueryNow = (sql: string, params?: unknown[]) => ({ data: all(sql, params), isLoading: false });

// ---------- Supabase, for the phone in hand ----------

type Answer = { data: Row | Row[] | null; count?: number | null; error: { code?: string; message?: string; details?: string } | null };
const q = (name: string) => `"${name}"`;

async function request(login: Login, sql: string, params: unknown[]): Promise<Answer> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('set local role authenticated');
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: login.id, email: login.email })]);
    const { rows, rowCount } = await client.query(sql, params);
    await client.query('commit');
    return { data: rows as Row[], count: rowCount, error: null };
  } catch (error) {
    await client.query('rollback');
    const e = error as { code?: string; message?: string; detail?: string };
    // Supabase itself answers for a column that isn't there, with its own code.
    const missing = e.code === '42703' && /column "(\w+)" of relation "(\w+)"/.exec(e.message ?? '');
    if (missing) return { data: null, error: { code: 'PGRST204', message: `Could not find the '${missing[1]}' column of '${missing[2]}' in the schema cache` } };
    return { data: null, error: { code: e.code, message: e.message, details: e.detail } };
  } finally {
    client.release();
  }
}

// The few requests the connector makes, as PostgREST turns them into SQL.
export const phoneSupabase = {
  auth: { getSession: async () => ({ data: { session: { access_token: 'x', user: { id: current.login } } } }) },
  from: (table: string) => {
    const { login } = current;
    const add = (rows: Row[], end = '') => {
      const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))].map(q).join(', ');
      return request(login, `insert into ${table} (${cols}) select ${cols} from json_populate_recordset(null::${table}, $1::json) ${end}`, [JSON.stringify(rows)]);
    };
    return {
      insert: (row: Row) => add([row]),
      upsert: (rows: Row[]) => add(rows, 'on conflict (id) do nothing'),
      update: (row: Row) => ({
        eq: (_id: string, id: string) => {
          const set = Object.keys(row).map((k) => `${q(k)} = n.${q(k)}`).join(', ');
          return request(login, `update ${table} t set ${set} from json_populate_record(null::${table}, $1::json) n where t.id = $2`, [JSON.stringify(row), id]);
        },
      }),
      delete: () => ({ eq: (_id: string, id: string) => request(login, `delete from ${table} where id = $1`, [id]) }),
      select: (cols: string) => ({
        in: (_id: string, ids: string[]) => request(login, `select ${cols} from ${table} where id = any($1)`, [ids]),
        eq: (_id: string, id: string) => ({
          maybeSingle: async (): Promise<Answer> => {
            const { data, error } = await request(login, `select to_jsonb(x) as j from (select ${cols} from ${table} where id = $1) x`, [id]);
            return { data: (data as { j: Row }[] | null)?.[0]?.j ?? null, error };
          },
        }),
      }),
    };
  },
};

// ---------- Going online ----------

const syncConfig = readFileSync(join(import.meta.dirname, '..', '..', 'powersync', 'sync-config.yaml'), 'utf8');
function streamsFor(role: Phone['role']) {
  const [owner, cashier] = syncConfig.split('\nstreams:')[1].split('cashier_shop:');
  const part = role === 'owner' ? owner : cashier;
  return [...part.matchAll(/^\s+- (SELECT .*)$/gm)].map((m) => m[1]);
}

// Sends the phone's changes up, one transaction at a time.
export async function sendUp(phone: Phone, connector: { uploadData: (db: never) => Promise<void> }) {
  use(phone);
  while (phone.queue.length) {
    const crud = phone.queue[0];
    await connector.uploadData({
      getNextCrudTransaction: async () => ({ crud, complete: async () => {
        phone.queue.shift();
        phone.sqlite.exec(`DELETE FROM ps_crud WHERE id IN (SELECT id FROM ps_crud ORDER BY id LIMIT ${crud.length})`);
      } }),
    } as never);
    if (phone.queue[0] === crud) throw new Error('The change was not completed');
  }
}

// Replaces the phone's rows with what is online for its login (only once its
// own changes are up, like PowerSync).
export async function bringDown(phone: Phone) {
  if (phone.queue.length) throw new Error('Send the changes up first');
  for (const { name } of TABLES) phone.sqlite.exec(`DELETE FROM ${name}`);
  for (const query of streamsFor(phone.role)) {
    const table = /FROM (\w+)/.exec(query)![1];
    const { cols } = TABLES.find((t) => t.name === table)!;
    const rows = await asAdminSql<{ j: Row }>(`select to_jsonb(x) as j from (${query.replaceAll('auth.user_id()', `'${phone.login.id}'`)}) x`);
    for (const { j } of rows) {
      const names = ['id', ...cols.map((c) => c.name)].filter((c) => c in j);
      // Times come as "2026-12-19T14:02:11.123Z", in UTC.
      const values = names.map((c) => (/_at$/.test(c) && typeof j[c] === 'string' ? new Date(j[c] as string).toISOString() : j[c]));
      phone.sqlite.prepare(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...(values as SQLInputValue[]));
    }
  }
  phone.sqlite.exec('DELETE FROM changes');
}

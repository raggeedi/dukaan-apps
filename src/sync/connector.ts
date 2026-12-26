import { UpdateType, type AbstractPowerSyncDatabase, type CrudEntry, type PowerSyncBackendConnector } from '@powersync/web';
import { supabase, POWERSYNC_URL } from './supabase';
import { db, isOtherLogin, LOCAL_SHOP_ID, shopId } from '../db/database';
import { currentAccess, refreshAccess } from '../access/access';
import { t } from '../i18n/i18n';
import { reportError } from '../lib/errorReports';
import { SHOP_SETTINGS } from './shopSettings';
import { inMoneyOnline } from './oldMoney';
import { formatMoney } from '../lib/money';
import { foodName } from '../lib/foodNames';

// Postgres error codes that will never succeed if we try again
// (bad data, broken rule, or not allowed by Row Level Security).
// Such a change is skipped, so it does not block every change after it.
// PGRST204: a column the online database doesn't have yet (an SQL file in
// supabase/migrations was not run). Skipped too, so sales keep going up.
const NEVER_WORKS = [/^22...$/, /^23...$/, /^42501$/, /^PGRST204$/];

// Changes Supabase refused, kept on the phone so the More tab can show them
// (otherwise a refused sale would just quietly never reach the online database).
const REFUSED_KEY = 'dukaan.refused';
export type Refused = { table: string; message: string; at: string };
export function refusedChanges(): Refused[] {
  try {
    return JSON.parse(localStorage.getItem(REFUSED_KEY) ?? '[]');
  } catch {
    return [];
  }
}
export function clearRefusedChanges() {
  localStorage.removeItem(REFUSED_KEY);
}
// Rows waiting to go up that must not be kept online (see laterReturns).
const NOT_KEPT_KEY = 'dukaan.notKept';
const notKept = (): string[] => JSON.parse(localStorage.getItem(NOT_KEPT_KEY) ?? '[]') as string[];

function rememberRefused(table: string, error: { code?: string; message?: string; details?: string }) {
  const message = [error.message, error.details, error.code && `(code ${error.code})`].filter(Boolean).join(' ');
  const list = [{ table, message, at: new Date().toISOString() }, ...refusedChanges()].slice(0, 5);
  localStorage.setItem(REFUSED_KEY, JSON.stringify(list));
}

// Cancelling an order crosses out each of its dishes: one line on More, not one per dish.
function rememberOnce(table: string, message: string) {
  const [newest] = refusedChanges();
  if (newest?.message === message && Date.now() - Date.parse(newest.at) < 60_000) return;
  rememberRefused(table, { message });
}

// A change to an order that another phone had already closed online.
function closedOrderText(change: CrudEntry) {
  if (change.table === 'orders' && change.opData?.status === 'paid') return t('Another phone cancelled an order that was paid on this phone. The payment is kept.');
  if (change.table === 'orders' && change.opData?.status === 'cancelled') return t('Another phone already closed an order that was cancelled on this phone. Only that one is kept.');
  return t('Another phone already closed an order. A change to its dishes on this phone was not kept.');
}

// New rows are sent many at a time: one request per row took minutes for a
// big change (the restaurant demo is over 2,000 rows), and a dropped
// connection in the middle started it all again. A run of new rows (with no
// edits between them) is sent table by table in this order, so every row's
// parent (its product, client, sale or worker) is online before it.
const PARENTS_FIRST = [
  'staff', 'customers', 'products', 'restaurant_tables', 'sales', 'orders',
  'sale_items', 'order_items', 'stock_moves', 'credit_entries', 'expenses',
];
const BATCH_ROWS = 200;
const BATCH_BYTES = 1_000_000; // product photos are big: keep each request under ~1 MB
const PARALLEL = 8; // edits sent at the same time

type Change = CrudEntry;

// Why the last try to send changes failed ('' when it worked). Shown on More.
export let lastUploadError = '';
type Row = Record<string, unknown>;

// The "connector" is how PowerSync talks to our backend:
// 1. fetchCredentials: who is logged in (a Supabase login token)
// 2. uploadData: send changes made on this phone up to Supabase
export class SupabaseConnector implements PowerSyncBackendConnector {
  // Sales in the changes being sent that another phone already saved online:
  // two waiters with no internet both took the payment for one order. The
  // first one stays; the rest of the second one (its dishes, what a client
  // owes, closing the order) is left out too, so nothing is counted twice.
  // The same for two phones that both cancelled one sale (saveReturn.ts).
  private savedByOther = new Set<unknown>();

  async fetchCredentials() {
    const { data } = await supabase!.auth.getSession();
    if (!data.session || isOtherLogin(data.session.user.id)) return null; // not logged in: stay offline
    return { endpoint: POWERSYNC_URL!, token: data.session.access_token };
  }

  async uploadData(database: AbstractPowerSyncDatabase) {
    try {
      await this.uploadNext(database);
      lastUploadError = '';
    } catch (error) {
      // Kept for the More tab, so a change that keeps failing can be seen.
      const e = error as DbError & { name?: string };
      lastUploadError = [e.message, e.details, e.code && `(code ${e.code})`].filter(Boolean).join(' ') || String(error);
      throw error;
    }
  }

  private async uploadNext(database: AbstractPowerSyncDatabase) {
    // Changes come in "transactions": a sale and its items go up together.
    const transaction = await database.getNextCrudTransaction();
    if (!transaction) return;
    // The login ended (it could not be renewed): requests would go up as
    // "nobody", be refused, and the changes skipped for good. Keep them on
    // the phone instead; they go up after logging in again. The same when it is
    // another person's login (see isOtherLogin).
    const { data } = await supabase!.auth.getSession();
    if (!data.session || isOtherLogin(data.session.user.id)) throw new Error(t('The login has ended. Log in again on the More tab to send these changes.'));

    const ops = await inMoneyOnline(transaction.crud);
    this.savedByOther.clear();
    for (let i = 0; i < ops.length; ) {
      if (isNewRow(ops[i])) {
        let end = i;
        while (end < ops.length && isNewRow(ops[end])) end++;
        await this.sendNewRows(ops.slice(i, end));
        i = end;
      } else if (isEdit(ops[i])) {
        // A run of edits, each to a different row (changing the shop's money
        // edits every price and sale): sent several at a time.
        let end = i;
        const rows = new Set<string>();
        while (end < ops.length && isEdit(ops[end]) && !rows.has(rowKey(ops[end]))) rows.add(rowKey(ops[end++]));
        await this.sendTogether(ops.slice(i, end));
        i = end;
      } else {
        await this.sendOne(ops[i]);
        i++;
      }
    }
    await transaction.complete(); // tell PowerSync these changes are safe online
  }

  // New rows, many per request. If Supabase refuses a batch because of one
  // bad row, that batch goes again row by row, so only the bad row is skipped.
  private async sendNewRows(changes: Change[]) {
    const byTable = new Map<string, Change[]>();
    for (const change of changes) byTable.set(change.table, [...(byTable.get(change.table) ?? []), change]);
    const tables = [...byTable.keys()].sort((a, b) => order(a) - order(b));
    for (const table of tables) {
      for (const batch of batches(byTable.get(table)!)) {
        if (batch.length === 1) {
          await this.sendOne(batch[0]);
          continue;
        }
        // ignoreDuplicates: rows already online (sent before the connection
        // dropped) are left as they are, like the one-by-one insert does.
        const send = batch.filter((change) => !this.partOfOther(change));
        if (send.length === 0) continue;
        const { error } = await supabase!
          .from(table)
          .upsert(send.map(rowOf), { onConflict: 'id', ignoreDuplicates: true, defaultToNull: false });
        if (!error) continue;
        if (!refusedForGood(error)) throw error; // e.g. no internet: PowerSync tries again soon
        for (const change of send) await this.sendOne(change);
      }
    }
  }

  // Edits to different rows, PARALLEL at a time. An edit sets the same
  // values when it is sent again, so after a failure all of them are tried
  // again later, in the same order.
  private async sendTogether(changes: Change[]) {
    let next = 0;
    let failure: unknown = null;
    const worker = async () => {
      while (next < changes.length) {
        const change = changes[next++];
        try {
          await this.sendOne(change);
        } catch (error) {
          failure ??= error;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, changes.length) }, worker));
    if (failure) throw failure;
  }

  // One change. A change Supabase will never take is skipped and shown on
  // the More tab; anything else (no internet) is thrown, to try again later.
  private async sendOne(change: Change) {
    const data = rowOf(change);
    if (this.partOfOther(change)) return;
    if (change.table === 'sales' && change.op === UpdateType.PUT && change.opData?.returns_sale_id && notKept().includes(change.id)) {
      this.savedByOther.add(change.id);
      return;
    }
    const realShop = shopId();
    let result;
    if (change.table === 'shops') {
      // The shop row already exists online (made when you logged in),
      // so only its settings are copied up: name, business type, and the
      // money ones (More → Money and payments).
      if (change.op === UpdateType.DELETE) return;
      const patch: Row = {};
      for (const key of SHOP_SETTINGS) if (data[key] !== undefined) patch[key] = data[key];
      if (Object.keys(patch).length === 0) return;
      result = await supabase!.from('shops').update(patch, { count: 'exact' }).eq('id', realShop);
      await this.keepIfLocked(result);
    } else if (change.op === UpdateType.PUT) {
      result = await supabase!.from(change.table).insert(data);
      if (clientIsGone(result.error) && (await this.bringBackClient(data.customer_id)))
        result = await supabase!.from(change.table).insert(data);
      // The SQL file for sales paid both ways was not run yet: the sale goes up
      // as a cash sale, instead of being skipped and lost.
      if (result.error?.code === 'PGRST204' && /'mobile_(by|amount)'/.test(result.error.message)) {
        reportError(result.error, 'sync', 'Sale paid both ways, saved as cash');
        const { mobile_by: _by, mobile_amount: _amount, ...asCash } = data;
        // The receipt then says all of it was paid in cash. (Cash in other money keeps its own amount.)
        if (typeof asCash.cash_given === 'number' && !asCash.paid_currency) asCash.cash_given += Number(data.mobile_amount ?? 0);
        result = await supabase!.from(change.table).insert(asCash);
      }
      // Already online (we sent it before, then lost the connection): fine.
      // Only for the row's own id: another "already used" (like a worker's
      // email that is already in Staff) is a real refusal, shown on More.
      if (result.error?.code === '23505' && /_pkey/.test(result.error.message)) {
        if (change.table === 'sales') await this.checkSavedByOther(change);
        if (change.table === 'stock_moves') await this.checkCountedByOther(change);
        if (change.table === 'credit_entries') await this.checkOldDebtByOther(change);
        return;
      }
    } else if (change.op === UpdateType.PATCH) {
      const send = () => supabase!.from(change.table).update(data, { count: 'exact' }).eq('id', change.id);
      result = await send();
      if (clientIsGone(result.error) && (await this.bringBackClient(data.customer_id))) result = await send();
      await this.keepIfLocked(result);
      // A closed order refuses changes. When it is this same change, sent
      // before the connection dropped, there is nothing to tell anyone.
      if (result.error?.code === '42501' && /^order/.test(change.table) && (await this.alreadyOnline(change, data))) return;
    } else {
      result = await supabase!.from(change.table).delete().eq('id', change.id);
      // Another phone used it meanwhile (a sample dish that was really sold):
      // it stays, and comes back to this phone. That is right, not a problem.
      if (result.error?.code === '23503') return;
    }
    if (!result.error) return;
    if (!(await refusedForGoodNow(result.error))) throw result.error;
    // Another phone paid or cancelled this order first: said in plain words.
    // Nothing is broken, so it is not reported as an error.
    if (/^order/.test(change.table) && /This order is closed/.test(result.error.message ?? '')) return rememberOnce(change.table, closedOrderText(change));
    console.error('Supabase refused this change, so it was skipped:', result.error);
    reportError(result.error, 'sync', `${change.table} ${change.op}`);
    rememberRefused(change.table, result.error);
  }

  // The client of this sale (or order, or payment) was deleted on another
  // phone, which could not see it yet: a client with no history may be
  // deleted. The sale must not be lost, so its client goes online again. This
  // phone still has the row: nothing comes down before its changes are up.
  private async bringBackClient(id: unknown) {
    if (!id) return false;
    const client = await db.getOptional<Row>('SELECT * FROM customers WHERE id = ?', [id]);
    if (!client) return false;
    if (client.shop_id === LOCAL_SHOP_ID) client.shop_id = shopId();
    // Never set on a new row, and a database without that column (its SQL not
    // run yet) would refuse the client, and the sale with them.
    delete client.joined_to;
    const { error } = await supabase!.from('customers').upsert([client], { onConflict: 'id', ignoreDuplicates: true });
    if (error && !refusedForGood(error)) throw error; // e.g. no internet: all of it is tried again
    return !error;
  }

  // A shop whose month ended may not write. For a new row the database says
  // so, but an edit just changes nothing, with no error: a cancelled order or
  // a new price would be lost without a word. So when no row was changed, ask
  // if the shop is on; if not, the edit stays on the phone until it is.
  // (Shop on: the row was deleted on another phone, so there is nothing to do.)
  private async keepIfLocked(result: { error: DbError | null; count: number | null }) {
    if (result.error || result.count !== 0) return;
    if ((await refreshAccess()) && currentAccess().kind === 'active') return;
    throw new Error(t('The shop is not switched on now. This change stays on the phone and goes up later.'));
  }

  // A sale with this id is already online. Sent by this phone before the
  // connection dropped, or another phone's payment of the same order (they
  // share the order's id)? The time tells: it has thousandths of a second.
  private async checkSavedByOther(change: Change) {
    const { data, error } = await supabase!.from('sales').select('total, created_at').eq('id', change.id).maybeSingle();
    if (error) throw error;
    if (!data || same(data.created_at, change.opData?.created_at)) return;
    this.savedByOther.add(change.id);
    if (change.opData?.returns_sale_id) await this.laterReturns(change);
    rememberRefused('sales', {
      message: change.opData?.returns_sale_id
        ? t('Another phone already cancelled this sale ({money}). Only that one is kept.', { money: formatMoney(Math.abs(data.total)) })
        : t('Another phone already saved the payment of this order ({money}). Only that one is kept.', { money: formatMoney(data.total) }),
    });
  }

  // Another phone counted this product too, while one of them had no internet
  // (they make the same id, see stock/countId.ts). The first count is kept.
  // Say so when the other one found another number.
  private async checkCountedByOther(change: Change) {
    const { data, error } = await supabase!.from('stock_moves').select('qty_change').eq('id', change.id).maybeSingle();
    if (error) throw error;
    if (!data || Number(data.qty_change) === Number(change.opData?.qty_change)) return;
    const product = await db.getOptional<{ name: string }>('SELECT name FROM products WHERE id = ?', [change.opData?.product_id]);
    rememberRefused('stock_moves', {
      message: t('Another phone already counted {name}. Its count is kept. If the stock is not right, count it again.', { name: foodName(product?.name ?? '') }),
    });
  }

  // The same for a client's old debt, changed on two phones (setOldDebt).
  private async checkOldDebtByOther(change: Change) {
    const { data, error } = await supabase!.from('credit_entries').select('amount').eq('id', change.id).maybeSingle();
    if (error) throw error;
    if (!data || Number(data.amount) === Number(change.opData?.amount)) return;
    const client = await db.getOptional<{ name: string }>('SELECT name FROM customers WHERE id = ?', [change.opData?.customer_id]);
    rememberRefused('credit_entries', {
      message: t('Another phone already changed the old debt of {name}. That change is kept. Look at it, and change it again if it is not right.', { name: client?.name ?? '' }),
    });
  }

  // This phone took some of a sale back, and more of it later, all with no
  // internet. The first one is not kept (another phone was first), so the
  // later ones, worked out from it, are wrong too: together with the other
  // phone's, more would come back than was sold. They are left out as well.
  private async laterReturns(change: Change) {
    const waiting = await db.getAll<{ data: string }>('SELECT data FROM ps_crud WHERE data LIKE ?', [`%${String(change.opData?.returns_sale_id)}%`]);
    const ids = waiting
      .map((row) => JSON.parse(row.data) as { op: string; type: string; id: string; data?: Row })
      .filter((w) => w.op === 'PUT' && w.type === 'sales' && w.data?.returns_sale_id === change.opData?.returns_sale_id && w.id !== change.id)
      .map((w) => w.id);
    if (ids.length) localStorage.setItem(NOT_KEPT_KEY, JSON.stringify([...notKept(), ...ids].slice(-50)));
  }

  // Stock changes don't say which sale they are from, but what is sent at
  // once is one sale: when another phone saved it, its stock is left out too.
  private partOfOther(change: Change) {
    if (this.savedByOther.size === 0) return false;
    return change.table === 'stock_moves' || this.savedByOther.has(change.opData?.sale_id);
  }

  private async alreadyOnline(change: Change, data: Row) {
    const { data: row, error } = await supabase!.from(change.table).select(Object.keys(data).join(', ')).eq('id', change.id).maybeSingle();
    if (error) throw error;
    return !!row && Object.entries(data).every(([key, value]) => same((row as unknown as Row)[key], value));
  }
}

const isNewRow = (change: Change) => change.op === UpdateType.PUT && change.table !== 'shops';
// An edit to an order (paid, cancelled) is sent on its own, after every
// change before it: cancelling crosses out the order's dishes first, then
// closes the order. Sent at the same time, the order could be closed online
// first, and the database then refuses the dishes ("This order is closed"),
// so the cancelled order kept its dishes and the food lost was missing.
// Joining clients too: online, a join also changes the clients joined into
// that one earlier, so two joins at the same time wait for each other and one
// of them is stopped.
const isEdit = (change: Change) =>
  change.op === UpdateType.PATCH && change.table !== 'shops' && change.table !== 'orders' && change.opData?.joined_to === undefined;
const rowKey = (change: Change) => `${change.table}/${change.id}`;
const order = (table: string) => {
  const n = PARENTS_FIRST.indexOf(table);
  return n === -1 ? PARENTS_FIRST.length : n;
};

// The row as Supabase gets it. Rows made before going online belong to the
// phone's own pretend shop: they go up as part of the real online shop.
function rowOf(change: Change): Row {
  const data: Row = { ...change.opData };
  if (data.shop_id === LOCAL_SHOP_ID) data.shop_id = shopId();
  if (change.op === UpdateType.PUT) data.id = change.id;
  return data;
}

// The same value, online and on the phone? Times are written differently
// ("2026-12-19T14:02:11+00:00" and "2026-12-19 14:02:11", both UTC).
function same(online: unknown, phone: unknown) {
  if ((online ?? null) === (phone ?? null) || String(online) === String(phone)) return true;
  if (typeof online !== 'string' || typeof phone !== 'string') return false;
  return Date.parse(online) === Date.parse(phone.replace(' ', 'T').replace(/Z$/, '') + 'Z');
}

// Splits rows into requests of at most BATCH_ROWS rows and about BATCH_BYTES.
function batches(changes: Change[]): Change[][] {
  const out: Change[][] = [];
  let current: Change[] = [];
  let bytes = 0;
  for (const change of changes) {
    const size = JSON.stringify(change.opData ?? {}).length;
    if (current.length > 0 && (current.length >= BATCH_ROWS || bytes + size > BATCH_BYTES)) {
      out.push(current);
      current = [];
      bytes = 0;
    }
    current.push(change);
    bytes += size;
  }
  if (current.length > 0) out.push(current);
  return out;
}

type DbError = { code?: string; message?: string; details?: string };
// A row whose client is not online. The database's own check (is everything on
// this row from this shop?) answers before the link to the client does.
const clientIsGone = (error: DbError | null) =>
  (error?.code === '23503' && /customer_id_fkey/.test(error.message ?? '')) || (error?.code === '42501' && /another shop's data/.test(error.message ?? ''));
const refusedForGood = (error: DbError) => NEVER_WORKS.some((pattern) => pattern.test(error.code ?? ''));

// Like refusedForGood, but "not allowed" (42501) while the shop is waiting for
// approval or its month ended is not the change's fault: it is kept on the
// phone and goes up once the shop is switched on again, instead of being lost.
async function refusedForGoodNow(error: DbError) {
  if (error.code === '42501') {
    // Couldn't ask (no internet, login trouble): keep it and try again later.
    if (!(await refreshAccess())) return false;
    if (currentAccess().kind !== 'active') return false;
  }
  return refusedForGood(error);
}

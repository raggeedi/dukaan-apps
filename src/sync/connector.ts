import { UpdateType, type AbstractPowerSyncDatabase, type PowerSyncBackendConnector } from '@powersync/web';
import { supabase, POWERSYNC_URL } from './supabase';
import { LOCAL_SHOP_ID, shopId } from '../db/database';
import { currentAccess, refreshAccess } from '../access/access';

// Postgres error codes that will never succeed if we try again
// (bad data, broken rule, or not allowed by Row Level Security).
// Such a change is skipped, so it does not block every change after it.
// PGRST204: a column the online database doesn't have yet (an SQL file in
// supabase/migrations was not run). Skipped too, so sales keep going up.
const NEVER_WORKS = [/^22...$/, /^23...$/, /^42501$/, /^PGRST204$/];

// The shop row's columns a phone may change (see uploadData below).
const SHOP_SETTINGS = ['name', 'currency', 'business_type', 'country', 'extra_currencies', 'rates', 'pay_methods', 'categories'];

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
function rememberRefused(table: string, error: { code?: string; message?: string; details?: string }) {
  const message = [error.message, error.details, error.code && `(code ${error.code})`].filter(Boolean).join(' ');
  const list = [{ table, message, at: new Date().toISOString() }, ...refusedChanges()].slice(0, 5);
  localStorage.setItem(REFUSED_KEY, JSON.stringify(list));
}

// The "connector" is how PowerSync talks to our backend:
// 1. fetchCredentials: who is logged in (a Supabase login token)
// 2. uploadData: send changes made on this phone up to Supabase
export class SupabaseConnector implements PowerSyncBackendConnector {
  async fetchCredentials() {
    const { data } = await supabase!.auth.getSession();
    if (!data.session) return null; // not logged in: stay offline
    return { endpoint: POWERSYNC_URL!, token: data.session.access_token };
  }

  async uploadData(database: AbstractPowerSyncDatabase) {
    // Changes come in "transactions": a sale and its items go up together.
    const transaction = await database.getNextCrudTransaction();
    if (!transaction) return;

    const realShop = shopId();
    let table = '';
    try {
      for (const change of transaction.crud) {
        table = change.table;
        const data: Record<string, unknown> = { ...change.opData };
        // Rows made before going online belong to the phone's own pretend
        // shop. Send them up as part of the real online shop instead.
        if (data.shop_id === LOCAL_SHOP_ID) data.shop_id = realShop;

        let result;
        if (change.table === 'shops') {
          // The shop row already exists online (made when you logged in),
          // so only its settings are copied up: name, business type, and the
          // money ones (More → Money and payments).
          if (change.op === UpdateType.DELETE) continue;
          const patch: Record<string, unknown> = {};
          for (const key of SHOP_SETTINGS) if (data[key] !== undefined) patch[key] = data[key];
          if (Object.keys(patch).length === 0) continue;
          result = await supabase!.from('shops').update(patch).eq('id', realShop);
        } else if (change.op === UpdateType.PUT) {
          result = await supabase!.from(change.table).insert({ ...data, id: change.id });
          // Already online (we sent it before, then lost the connection): fine.
          // Only for the row's own id: another "already used" (like a worker's
          // email that is already in Staff) is a real refusal, shown on More.
          if (result.error?.code === '23505' && /_pkey/.test(result.error.message)) continue;
        } else if (change.op === UpdateType.PATCH) {
          result = await supabase!.from(change.table).update(data).eq('id', change.id);
        } else {
          result = await supabase!.from(change.table).delete().eq('id', change.id);
        }
        if (result.error) throw result.error;
      }
      await transaction.complete(); // tell PowerSync these changes are safe online
    } catch (error) {
      const code = (error as { code?: string }).code ?? '';
      // Refused because the shop is waiting for approval or its month ended
      // (not because of the change itself): keep it on the phone. It goes up
      // once the shop is switched on again, instead of being lost.
      if (code === '42501') {
        await refreshAccess();
        if (currentAccess().kind !== 'active') throw error;
      }
      if (NEVER_WORKS.some((pattern) => pattern.test(code))) {
        console.error('Supabase refused this change, so it was skipped:', error);
        rememberRefused(table, error as { code?: string; message?: string; details?: string });
        await transaction.complete();
      } else {
        throw error; // e.g. no internet: PowerSync tries again in a few seconds
      }
    }
  }
}

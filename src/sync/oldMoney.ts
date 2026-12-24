import { UpdateType, type CrudEntry } from '@powersync/web';
import { db, shopId } from '../db/database';
import { decimalsOf } from '../lib/money';
import { readJson } from '../lib/shopMoney';
import { t } from '../i18n/i18n';
import { supabase } from './supabase';

// A phone with no internet sells in shillings while the owner changes the
// shop's money to dollars on another phone. The sale goes up later: 5,500
// shillings would become 5,500 cents, $55.00. So before amounts are sent, they
// are changed the same way the owner's change did it to every amount online.
//
// How it is known: nothing comes down to a phone while its own changes wait,
// so its shop row still says which money those changes are in.

type Row = Record<string, unknown>;

// The columns with an amount in the shop's money (the same ones as
// scaleAllMoney in settings/settingsActions.ts).
const AMOUNTS: Record<string, string[]> = {
  products: ['price', 'cost_price'],
  sales: ['total', 'cash_given', 'change_given', 'book_change', 'mobile_amount'],
  sale_items: ['unit_price', 'unit_cost'],
  credit_entries: ['amount'],
  expenses: ['amount', 'unit_price'],
  orders: ['delivery_fee'],
  order_items: ['unit_price'],
};
// The database refuses 0 here: a very small debt becomes the smallest amount.
const NOT_ZERO = ['credit_entries', 'expenses'];

const hasAmount = (c: CrudEntry) => c.op !== UpdateType.DELETE && (AMOUNTS[c.table] ?? []).some((col) => c.opData?.[col]);

// The changes with their amounts in the money the shop has online now.
export async function inMoneyOnline(ops: CrudEntry[]): Promise<CrudEntry[]> {
  if (!ops.some(hasAmount)) return ops;
  const here = await db.getOptional<{ currency: string | null }>('SELECT currency FROM shops ORDER BY id = ? DESC LIMIT 1', [shopId()]);
  const { data: online, error } = await supabase!.from('shops').select('currency, rates').eq('id', shopId()).maybeSingle();
  if (error) throw error;
  const from = here?.currency ?? 'UGX';
  const to = online?.currency ?? 'UGX';
  if (!here || !online || from === to) return ops;
  // This phone changed the money itself, and that is still waiting to go up:
  // these amounts and that change go up in the order they were made.
  if (await db.getOptional(`SELECT id FROM ps_crud WHERE data LIKE '%"type":"shops"%' AND data LIKE '%"currency":%' LIMIT 1`)) return ops;

  const cents = 10 ** (decimalsOf(to) - decimalsOf(from));
  const factor = await changedBy(from, to, readJson<Record<string, number>>(online.rates as string | null, {}), cents);
  return ops.map((c) => (hasAmount(c) || c.opData?.paid_rate ? ({ ...c, opData: scaled(c.table, c.opData!, factor, cents) } as CrudEntry) : c));
}

function scaled(table: string, data: Row, factor: number, cents: number): Row {
  const out = { ...data };
  for (const col of AMOUNTS[table] ?? []) {
    const old = out[col];
    if (typeof old !== 'number' || old === 0) continue;
    const now = Math.round(old * factor);
    out[col] = now === 0 && col === 'amount' && NOT_ZERO.includes(table) ? Math.sign(old) : now;
  }
  // "1 of the shop's money = this many of the other" (see scaleAllMoney).
  if (table === 'sales' && typeof out.paid_rate === 'number') out.paid_rate = out.paid_rate / (factor / cents);
  return out;
}

// What the owner's change multiplied every amount by. Either the rate
// (5,500 at $1 = 3,700 is $1.49) or only the cents ("Keep the same numbers"):
// the prices online, next to the old ones on this phone, tell which.
async function changedBy(from: string, to: string, rates: Record<string, number>, cents: number): Promise<number> {
  const perDollar = (code: string) => (code === 'USD' ? 1 : rates[code]);
  const byRate = perDollar(from) > 0 && perDollar(to) > 0 ? (perDollar(to) / perDollar(from)) * cents : null;
  // The dearest products: the least rounding.
  const mine = await db.getAll<{ id: string; price: number }>('SELECT id, price FROM products WHERE price > 0 ORDER BY price DESC LIMIT 20');
  const { data, error } = await supabase!.from('products').select('id, price').in('id', mine.map((p) => p.id));
  if (error) throw error;
  const prices = (data ?? []) as { id: string; price: number }[];
  const seen = prices
    .map((p) => p.price / mine.find((m) => m.id === p.id)!.price)
    .filter((r) => r > 0)
    .sort((a, b) => a - b);
  if (seen.length === 0) return byRate ?? cents;
  const middle = seen[Math.floor(seen.length / 2)]; // one price changed by hand doesn't matter
  // 500 shillings became 14 cents, not 13.5: allow for that rounding.
  const rounding = 0.02 + 0.5 / Math.max(1, ...prices.map((p) => p.price));
  const near = (x: number | null) => x !== null && Math.abs(middle / x - 1) < rounding;
  if (near(byRate)) return byRate!;
  if (near(cents)) return cents;
  // The new money is online, but the new prices are still on their way.
  if (near(1)) throw new Error(t('The shop’s money is being changed. This goes up in a moment.'));
  return middle;
}

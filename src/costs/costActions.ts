import { useQuery } from '@powersync/react';
import { currentStaffId, db, shopId } from '../db/database';
import { changeCostTypes, readCostTypes } from './costTypes';
import { dayStart, parseDbTime, sameDay, toDbTime } from '../lib/dates';

// Every write for costs. Like the rest of the app it goes to the phone's own
// database first, so it works offline and syncs later.

export type CostInput = {
  id?: string;
  type: string; // a cost type id (see costTypes.ts)
  amount: number;
  paidBy: string; // 'cash', 'momo', 'airtel' ...
  note: string;
  day: Date; // which day it was spent (a monthly cost: a day in its month)
  monthly?: boolean;
};

// A cost on another day than today is saved at the same clock time on that day.
function timeFor(day: Date, keep?: string | null): string {
  if (keep) {
    const old = new Date(keep.replace(' ', 'T').replace(/Z$/, '') + 'Z');
    if (sameDay(old, day)) return keep;
  }
  const now = new Date();
  const at = dayStart(day);
  at.setHours(now.getHours(), now.getMinutes(), now.getSeconds());
  return toDbTime(at);
}

// When the money left, if not on the cost's own day (null = on that day).
//   - Owed (an older version) and paid now: it leaves today.
//   - A monthly cost for an earlier month (December's staff pay, paid on 2
//     January): it counts in December's profit but leaves the drawer today.
//     Moving it to another month later doesn't move the money.
type Before = { created_at: string; paid_by: string | null; paid_at: string | null; amount: number };
function paidAtFor(c: CostInput, createdAt: string, old: Before | null): string | null {
  if (c.paidBy === 'owed') return null;
  if (old?.paid_by === 'owed') return toDbTime(new Date());
  if (old?.paid_at) return old.paid_at;
  if (!c.monthly) return null;
  const left = old ? parseDbTime(old.created_at) : new Date();
  return sameDay(left, parseDbTime(createdAt)) ? null : toDbTime(left);
}

// Changing a cost keeps what an older version wrote with it (who was paid, a
// receipt photo): the form no longer asks for those. "4 × 12,000" goes when
// the amount changes, because it is not right any more.
export async function saveCost(c: CostInput) {
  const values = [c.type, c.amount, c.paidBy, c.note.trim() || null];
  if (c.id) {
    const old = await db.getOptional<Before>('SELECT created_at, paid_by, paid_at, amount FROM expenses WHERE id = ?', [c.id]);
    const createdAt = timeFor(c.day, old?.created_at);
    const sums = old && old.amount !== c.amount ? ', qty = NULL, unit_price = NULL' : '';
    await db.execute(`UPDATE expenses SET type = ?, amount = ?, paid_by = ?, note = ?, created_at = ?, paid_at = ?${sums} WHERE id = ?`, [
      ...values,
      createdAt,
      paidAtFor(c, createdAt, old),
      c.id,
    ]);
  } else {
    const createdAt = timeFor(c.day);
    await db.execute(
      `INSERT INTO expenses (id, shop_id, type, amount, paid_by, note, staff_id, created_at, paid_at)
       VALUES (uuid(), ?, ?, ?, ?, ?, ?, ?, ?)`,
      [shopId(), ...values, currentStaffId(), createdAt, paidAtFor(c, createdAt, null)],
    );
  }
}

export async function removeCost(id: string) {
  await db.execute('DELETE FROM expenses WHERE id = ?', [id]);
}

// A cost that was owed (written by an older version) is paid now. It stays on its own day (that day's
// profit), but the money comes out of the drawer today.
export async function payOwedCost(id: string, paidBy: string) {
  await db.execute("UPDATE expenses SET paid_by = ?, paid_at = datetime('now') WHERE id = ? AND paid_by = 'owed'", [paidBy, id]);
}

// Every cost type of this shop, and a way to change them. Redraws by itself
// when another phone changes them.
export function useCostTypes() {
  const { data, isLoading } = useQuery<{ cost_types: string | null }>('SELECT cost_types FROM shops ORDER BY id = ? DESC LIMIT 1', [shopId()]);
  const types = readCostTypes(data[0]?.cost_types);
  return { types, loaded: !isLoading, change: changeCostTypes };
}

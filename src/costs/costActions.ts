import { useQuery } from '@powersync/react';
import { currentStaffId, db, shopId } from '../db/database';
import { changeCostTypes, readCostTypes } from './costTypes';
import { dayStart, sameDay, toDbTime } from '../lib/dates';

// Every write for costs. Like the rest of the app it goes to the phone's own
// database first, so it works offline and syncs later.

export type CostInput = {
  id?: string;
  type: string; // a cost type id (see costTypes.ts)
  amount: number;
  paidBy: string; // 'cash', 'momo', 'airtel' ...
  note: string;
  day: Date; // which day it was spent (a monthly cost: a day in its month)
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

// Changing a cost keeps what an older version wrote with it (how much ×
// price, who was paid, a receipt photo): the form no longer asks for those.
export async function saveCost(c: CostInput) {
  const values = [c.type, c.amount, c.paidBy, c.note.trim() || null];
  if (c.id) {
    const old = await db.getOptional<{ created_at: string; paid_by: string | null; paid_at: string | null }>(
      'SELECT created_at, paid_by, paid_at FROM expenses WHERE id = ?',
      [c.id],
    );
    // It was owed (an older version) and is paid now: the money leaves the drawer today.
    const paidAt = c.paidBy === 'owed' ? null : old?.paid_by === 'owed' ? toDbTime(new Date()) : (old?.paid_at ?? null);
    await db.execute('UPDATE expenses SET type = ?, amount = ?, paid_by = ?, note = ?, created_at = ?, paid_at = ? WHERE id = ?', [
      ...values,
      timeFor(c.day, old?.created_at),
      paidAt,
      c.id,
    ]);
  } else {
    await db.execute(
      `INSERT INTO expenses (id, shop_id, type, amount, paid_by, note, staff_id, created_at)
       VALUES (uuid(), ?, ?, ?, ?, ?, ?, ?)`,
      [shopId(), ...values, currentStaffId(), timeFor(c.day)],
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

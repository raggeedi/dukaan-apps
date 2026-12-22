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
  qty: number | null; // 4 (kg) ...
  unitPrice: number | null; // ... at 12,000 each
  paidTo: string; // who was paid: "Xaliimo · meat stall"
  paidBy: string; // 'cash', 'mtn' ... or 'owed' (not paid yet: the shop owes the seller)
  note: string;
  photo: string | null; // the receipt, a small JPEG as a data: URL
  day: Date; // which day it was spent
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

export async function saveCost(c: CostInput) {
  const values = [c.type, c.amount, c.qty, c.unitPrice, c.paidTo.trim() || null, c.paidBy, c.note.trim() || null, c.photo];
  if (c.id) {
    const old = await db.getOptional<{ created_at: string; paid_by: string | null; paid_at: string | null }>(
      'SELECT created_at, paid_by, paid_at FROM expenses WHERE id = ?',
      [c.id],
    );
    // It was owed and is paid now: the money leaves the drawer today.
    const paidAt = c.paidBy === 'owed' ? null : old?.paid_by === 'owed' ? toDbTime(new Date()) : (old?.paid_at ?? null);
    await db.execute(
      `UPDATE expenses SET type = ?, amount = ?, qty = ?, unit_price = ?, paid_to = ?, paid_by = ?, note = ?, photo = ?,
         created_at = ?, paid_at = ? WHERE id = ?`,
      [...values, timeFor(c.day, old?.created_at), paidAt, c.id],
    );
  } else {
    await db.execute(
      `INSERT INTO expenses (id, shop_id, type, amount, qty, unit_price, paid_to, paid_by, note, photo, staff_id, created_at)
       VALUES (uuid(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [shopId(), ...values, currentStaffId(), timeFor(c.day)],
    );
  }
}

export async function removeCost(id: string) {
  await db.execute('DELETE FROM expenses WHERE id = ?', [id]);
}

// A cost that was owed is paid now. It stays on its own day (that day's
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

// A receipt photo, made small before saving (at most 640 px on its long
// side), so it stays a few dozen KB and goes online on a slow connection.
const RECEIPT_SIDE = 640;
export async function receiptPhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, RECEIPT_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.6);
}

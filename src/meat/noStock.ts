import { db } from '../db/database';
import { isMeatShop } from '../lib/meat';
import { isPlateMode } from '../lib/units';

// A meat shop has no stock numbers: a goat is weighed whole, so nobody knows
// how much of it is boneless until it is sold. The shop just sells, and marks
// a meat finished when nothing is left.
//
// (The stock moves of its sales are still saved, as in every shop, so phones
// with an older version and a later change of business type keep working. They
// are only never shown.)
export const sellsWithoutStock = () => isMeatShop() && !isPlateMode();

// Kept in the same column as a restaurant's "sold out today", which workers may
// change online too. But a word instead of the day: a meat stays finished until
// someone brings it back, also tomorrow.
export const FINISHED = 'finished';
export const isFinished = (p: { sold_out_on?: string | null }) => p.sold_out_on === FINISHED;

export async function setFinished(productIds: string[], finished: boolean) {
  await db.writeTransaction(async (tx) => {
    for (const id of productIds) {
      // Only what really changes: each changed row is sent online.
      await tx.execute(`UPDATE products SET sold_out_on = ? WHERE id = ? AND COALESCE(sold_out_on, '') ${finished ? '!=' : '='} '${FINISHED}'`, [finished ? FINISHED : null, id]);
    }
  });
}

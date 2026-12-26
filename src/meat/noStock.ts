import { db } from '../db/database';
import { isMeatShop, meatKind } from '../lib/meat';
import { photoForName } from '../lib/shopPhotos';
import { isPlateMode } from '../lib/units';

// A meat shop sells in two ways.
//
// Goat, beef, camel (and the rest) have no stock numbers: a goat is weighed
// whole, so nobody knows how much of it is boneless until it is sold. The shop
// just sells, and marks a meat finished when nothing is left. Its profit is
// what was sold less what the animals cost.
//
// Chicken, fish and milk come in as they are sold, so they have stock like
// in every shop: deliveries, a count, low-stock warnings and a buying price.
//
// (The stock moves of every sale are saved, also of goat. Those are never shown.)
export const sellsWithoutStock = () => isMeatShop() && !isPlateMode();

type Named = { name: string | null; category: string | null };
// Chicken, fish or milk: by its group, or by its name in a group of the owner's
// own. "Fish & other" also has duck and turkey, which are not fish.
export function isCounted({ name, category }: Named): boolean {
  if (category === 'Chicken' || category === 'Milk') return true;
  if (category === 'Beef' || category === 'Goat' || category === 'Camel') return false;
  const kind = meatKind(photoForName(name)?.id ?? '');
  if (kind) return kind.id === 'fish' || kind.category === 'Chicken' || kind.category === 'Milk';
  return category === 'Fish & other'; // Tilapia, Nile perch ...
}
// Does this product show stock? In a shop that isn't a meat shop, all do.
export const hasStock = (p: Named) => !sellsWithoutStock() || isCounted(p);

// Kept in the same column as a restaurant's "sold out today", which workers may
// change online too. But a word instead of the day: a meat stays finished until
// someone brings it back, also tomorrow.
export const FINISHED = 'finished';
// (What has stock is never finished: its stock says what is left.)
export const isFinished = (p: Named & { sold_out_on?: string | null }) => p.sold_out_on === FINISHED && !isCounted(p);

export async function setFinished(productIds: string[], finished: boolean) {
  await db.writeTransaction(async (tx) => {
    for (const id of productIds) {
      // Only what really changes: each changed row is sent online.
      await tx.execute(`UPDATE products SET sold_out_on = ? WHERE id = ? AND COALESCE(sold_out_on, '') ${finished ? '!=' : '='} '${FINISHED}'`, [finished ? FINISHED : null, id]);
    }
  });
}

import { db, shopId } from '../db/database';
import { MEAT_CATEGORIES } from '../lib/meat';
import { readJson } from '../lib/shopMoney';
import { NO_PICTURE } from '../lib/shopPhotos';
import type { Unit } from '../lib/units';

export type ReadyProduct = { name: string; unit: Unit; price: number; category: string };

// Warn when 2 kg (or 2 pieces) are left; the owner can change it on each product.
const LOW_STOCK = 2;

// Adds the things from the ready list that got a price, and the meat
// categories to the shop. A name that is already there (saved from another
// phone meanwhile) is not added twice. Returns how many were added.
export async function saveReadyList(products: ReadyProduct[]): Promise<number> {
  let added = 0;
  await db.writeTransaction(async (tx) => {
    added = 0;
    for (const p of products) {
      const same = await tx.getOptional('SELECT id FROM products WHERE lower(name) = lower(?) AND archived_at IS NULL LIMIT 1', [p.name]);
      if (same) continue;
      // No picture is saved: the app shows the one that fits the name.
      await tx.execute(
        `INSERT INTO products (id, shop_id, name, unit, price, category, emoji, low_stock_at, created_at)
         VALUES (uuid(), ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
        [shopId(), p.name, p.unit, p.price, p.category, NO_PICTURE, LOW_STOCK],
      );
      added++;
    }
    const shop = await tx.getOptional<{ categories: string | null }>('SELECT categories FROM shops ORDER BY id = ? DESC LIMIT 1', [shopId()]);
    const own = readJson<string[]>(shop?.categories, []);
    await tx.execute('UPDATE shops SET categories = ?', [JSON.stringify([...new Set([...own, ...MEAT_CATEGORIES])])]);
  });
  return added;
}

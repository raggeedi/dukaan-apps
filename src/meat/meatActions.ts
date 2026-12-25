import { db, shopId } from '../db/database';
import { hasMeatMarks, saveSells, withMeat, withoutMeat } from '../lib/meat';
import { readJson, shopCategories } from '../lib/shopMoney';
import { NO_PICTURE } from '../lib/shopPhotos';
import type { Unit } from '../lib/units';

export type ReadyProduct = { name: string; unit: Unit; price: number; category: string };

// Warn when 2 kg (or 2 pieces) are left; the owner can change it on each product.
const LOW_STOCK = 2;

// Adds the things from the ready list that got a price. A name that is already there (saved from another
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
  });
  await setMeatShop(true);
  return added;
}

// Makes the shop a meat shop, or a shop that sells many things, on every phone.
// Its products stay as they are.
export async function setMeatShop(meat: boolean) {
  // The answer on this phone counts until every screen has the shop's new
  // settings (then useMeatMark clears "meat").
  saveSells(meat ? 'meat' : 'all');
  const changed = await db.writeTransaction(async (tx) => {
    const shop = await tx.getOptional<{ categories: string | null }>('SELECT categories FROM shops ORDER BY id = ? DESC LIMIT 1', [shopId()]);
    const own = readJson<string[]>(shop?.categories, []);
    const used = await tx.getAll<{ category: string }>('SELECT DISTINCT category FROM products WHERE archived_at IS NULL');
    const next = meat ? withMeat(own) : withoutMeat(own, used.map((u) => u.category));
    if (next.length === own.length) return false;
    await tx.execute('UPDATE shops SET categories = ?', [JSON.stringify(next)]);
    return true;
  });
  // It already was one. But not while the screens still have the old settings
  // (this runs twice when "Meat" is tapped): for a moment nothing said "meat",
  // and "+ New product" opened the form of other shops. useMeatMark clears it then.
  if (meat && !changed && hasMeatMarks(shopCategories())) saveSells(null);
}

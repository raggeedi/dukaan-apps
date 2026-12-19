import { currentStaffId, db, demoWasCleared, shopId } from '../db/database';
import { DEMO_MENU, demoDishPhotos } from './demoMenu';
import { DISH_PHOTO_MOVES, REPLACED_PHOTOS, foodPhotoById, foodPhotoData, photoHash } from '../lib/foodPhotos';
import { demoAmount } from '../lib/shopMoney';

// Everything Restaurant mode writes: the business type, the menu, "sold out
// today" and money spent. Bills are normal sales, saved by the Sell screen.
// Like the rest of the app, it all goes to the phone's own database first,
// so it works offline and syncs later.

export type BusinessType = 'shop' | 'restaurant';

// Today's date on the phone, as 'YYYY-MM-DD' (for "sold out today").
export function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------- Business type ----------

// Switches this phone's business between shop and restaurant. On a phone
// that still has the demo, a restaurant with no menu gets a sample one.
export async function setBusinessType(type: BusinessType, forShopId = shopId()) {
  const photos = type === 'restaurant' && !demoWasCleared() ? await demoDishPhotos() : {};
  await db.writeTransaction(async (tx) => {
    await tx.execute('UPDATE shops SET business_type = ?', [type]);
    if (type !== 'restaurant' || demoWasCleared()) return;

    const dishes = await tx.get<{ n: number }>("SELECT count(*) AS n FROM products WHERE category IN ('Rice & meat', 'Breakfast')");
    if (dishes.n > 0) return;
    for (const dish of DEMO_MENU) {
      await tx.execute(
        `INSERT INTO products (id, shop_id, name, unit, price, cost_price, category, emoji, photo, low_stock_at, created_at)
         VALUES (uuid(), ?, ?, ?, ?, ?, ?, ?, ?, 0, datetime('now'))`,
        [forShopId, dish.name, dish.plate ? 'kg' : 'piece', demoAmount(dish.price), demoAmount(dish.cost), dish.category, dish.emoji, photos[dish.name] || null],
      );
    }
  });
}

// ---------- Menu ----------

export type Dish = {
  id?: string;
  name: string;
  price: number;
  costPrice: number | null;
  category: string;
  emoji: string;
  photo?: string | null; // a small JPEG (data URL), shown in place of the emoji
  plate: boolean; // sold by ¼, ½, ¾ plate (saved as unit 'kg', see src/lib/units.ts)
};

export async function saveDish(d: Dish) {
  if (d.id) {
    await db.execute('UPDATE products SET name = ?, unit = ?, price = ?, cost_price = ?, category = ?, emoji = ?, photo = ? WHERE id = ?', [
      d.name,
      d.plate ? 'kg' : 'piece',
      d.price,
      d.costPrice,
      d.category,
      d.emoji || '🍽️',
      d.photo ?? null,
      d.id,
    ]);
  } else {
    await db.execute(
      `INSERT INTO products (id, shop_id, name, unit, price, cost_price, category, emoji, photo, low_stock_at, created_at)
       VALUES (uuid(), ?, ?, ?, ?, ?, ?, ?, ?, 0, datetime('now'))`,
      [shopId(), d.name, d.plate ? 'kg' : 'piece', d.price, d.costPrice, d.category, d.emoji || '🍽️', d.photo ?? null],
    );
  }
}

// The switch on the Menu: off = sold out for the rest of today.
export async function setSoldOut(productId: string, soldOut: boolean) {
  await db.execute('UPDATE products SET sold_out_on = ? WHERE id = ?', [soldOut ? todayKey() : null, productId]);
}

// ---------- Expenses ----------

export async function addExpense(amount: number, note: string, paidBy: string) {
  await db.execute(
    `INSERT INTO expenses (id, shop_id, amount, note, paid_by, staff_id, created_at)
     VALUES (uuid(), ?, ?, ?, ?, ?, datetime('now'))`,
    [shopId(), amount, note.trim() || null, paidBy, currentStaffId()],
  );
}

export async function removeExpense(id: string) {
  await db.execute('DELETE FROM expenses WHERE id = ?', [id]);
}

// Sample dishes added before the food photos existed still show an emoji.
// Gives each one its photo, once per app start. Only a sample dish the owner
// hasn't changed (same name and emoji, no photo yet) is touched.
let demoPhotosChecked = false;
export async function addMissingDemoPhotos() {
  if (demoPhotosChecked) return;
  demoPhotosChecked = true;
  const bare = await db.getAll<{ name: string; emoji: string }>('SELECT name, emoji FROM products WHERE photo IS NULL');
  const missing = DEMO_MENU.filter((dish) => dish.photo && bare.some((p) => p.name === dish.name && p.emoji === dish.emoji));
  if (!missing.length) return;
  const photos = await demoDishPhotos();
  await db.writeTransaction(async (tx) => {
    for (const dish of missing) {
      if (!photos[dish.name]) continue;
      await tx.execute('UPDATE products SET photo = ? WHERE name = ? AND emoji = ? AND photo IS NULL', [
        photos[dish.name],
        dish.name,
        dish.emoji,
      ]);
    }
  });
}

// Dishes that still show a food photo that has since been replaced get the
// new photo with the same name, once per app start. A camera photo, or a
// ready-made photo that wasn't replaced, never matches and is left alone.
let replacedChecked = false;
export async function swapReplacedPhotos() {
  if (replacedChecked) return;
  replacedChecked = true;
  const rows = await db.getAll<{ id: string; name: string; photo: string }>("SELECT id, name, photo FROM products WHERE photo LIKE 'data:image/jpeg;base64,%'");
  const swaps: { id: string; photo: string }[] = [];
  const fresh: Record<string, string> = {};
  for (const row of rows) {
    const hash = await photoHash(row.photo);
    const move = DISH_PHOTO_MOVES.find((m) => m.dish === row.name && m.from.includes(hash));
    const newId = move?.to ?? REPLACED_PHOTOS[hash];
    const photo = newId && foodPhotoById(newId);
    if (!photo) continue;
    fresh[newId] ??= await foodPhotoData(photo.url);
    swaps.push({ id: row.id, photo: fresh[newId] });
  }
  if (!swaps.length) return;
  await db.writeTransaction(async (tx) => {
    for (const s of swaps) await tx.execute('UPDATE products SET photo = ? WHERE id = ?', [s.photo, s.id]);
  });
}

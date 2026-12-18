// The sample menu of a Somali restaurant, used by the restaurant demo and
// when a demo phone first switches to Restaurant.
//
// Rice, pasta and meat are sold by the plate, so a client can take ¼, ½ or ¾
// of each and mix them on one plate ("plate" is saved as unit 'kg', see
// src/lib/units.ts). Chapati, tea and sambuus are sold one by one.

import { foodPhotoById, foodPhotoData } from '../lib/foodPhotos';

export type DemoDish = {
  name: string;
  price: number; // a full plate, or one piece
  cost: number; // rough cost of the same
  category: string;
  emoji: string;
  plate: boolean; // sold by ¼, ½, ¾ plate
  photo?: string; // id of a ready-made food photo (lib/foodPhotos.ts)
};

const d = (name: string, price: number, cost: number, category: string, emoji: string, plate = false): DemoDish => ({
  name,
  price,
  cost,
  category,
  emoji,
  plate,
  photo: PHOTO_OF[name],
});

// Which ready-made photo each sample dish shows (Muufo has none: emoji).
const PHOTO_OF: Record<string, string> = {
  Bariis: 'bariis',
  Baasto: 'baasto',
  'Hilib ari': 'hilib-ari',
  'Hilib geel': 'hilib-basal',
  Digaag: 'digaag',
  Kalluun: 'kalluun',
  Suqaar: 'suqaar',
  Baradho: 'baradho',
  Sabaayad: 'chapati',
  Canjeero: 'canjeero',
  Ukun: 'eggs',
  Sambuus: 'sambuus',
  Moos: 'moos',
  Salaar: 'salad',
  'Shaah caano': 'shaah',
  'Cabitaan cambe': 'cambe',
  'Caano geel': 'caano-geel',
};

// The sample dishes' photos as data URLs (saved with the dish like a camera
// photo), by dish name. Read before a write transaction, which can't wait on fetch.
export async function demoDishPhotos(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  await Promise.all(
    DEMO_MENU.map(async (dish) => {
      const photo = dish.photo && foodPhotoById(dish.photo);
      if (photo) out[dish.name] = await foodPhotoData(photo.url).catch(() => '');
    }),
  );
  return out;
}

export const DEMO_MENU: DemoDish[] = [
  d('Bariis', 5000, 2000, 'Rice & meat', '🍚', true),
  d('Baasto', 5000, 1800, 'Rice & meat', '🍝', true),
  d('Hilib ari', 8000, 4000, 'Rice & meat', '🍖', true),
  d('Hilib geel', 10000, 5000, 'Rice & meat', '🥩', true),
  d('Digaag', 7000, 3500, 'Rice & meat', '🍗', true),
  d('Kalluun', 9000, 4500, 'Rice & meat', '🐟', true),
  d('Suqaar', 7000, 3500, 'Rice & meat', '🥩', true),
  d('Baradho', 3000, 1000, 'Rice & meat', '🥔', true),
  d('Sabaayad', 1000, 350, 'Breakfast', '🫓'),
  d('Canjeero', 1000, 300, 'Breakfast', '🥞'),
  d('Muufo', 1000, 350, 'Breakfast', '🫓'),
  d('Ukun', 1500, 600, 'Breakfast', '🍳'),
  d('Sambuus', 1000, 400, 'Snacks', '🥟'),
  d('Moos', 500, 200, 'Other', '🍌'),
  d('Salaar', 1000, 400, 'Other', '🥗'),
  d('Shaah caano', 1000, 300, 'Drinks', '☕'),
  d('Cabitaan cambe', 3000, 1200, 'Drinks', '🥤'),
  d('Caano geel', 2500, 1200, 'Drinks', '🥛'),
];

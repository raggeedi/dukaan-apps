// The sample menu of a Somali restaurant, used by the restaurant demo and
// when a demo phone first switches to Restaurant.
//
// Rice, pasta and meat are sold by the plate, so a client can take ¼, ½ or ¾
// of each and mix them on one plate ("plate" is saved as unit 'kg', see
// src/lib/units.ts). Chapati, tea and sambuus are sold one by one.

export type DemoDish = {
  name: string;
  price: number; // a full plate, or one piece
  cost: number; // rough cost of the same
  category: string;
  emoji: string;
  plate: boolean; // sold by ¼, ½, ¾ plate
};

const d = (name: string, price: number, cost: number, category: string, emoji: string, plate = false): DemoDish => ({
  name,
  price,
  cost,
  category,
  emoji,
  plate,
});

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

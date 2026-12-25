import { SO } from '../i18n/so';
import { shopCategories } from './shopMoney';
import { photoForName } from './shopPhotos';
import type { Text } from '../i18n/i18n';
import type { Unit } from './units';

// Meat shops. A meat shop is a normal shop that starts with a ready list: the
// owner types a price for what he sells (src/meat/StartList.tsx), and "New
// product" shows meat first instead of water and soda.

// One thing on the ready list. The id is its picture in shopPhotos.ts, the
// label its name. `either`: sold by the kg or by the piece, the owner picks.
export type MeatKind = { id: string; label: Text; category: string; unit: Unit; either?: boolean };

const kinds = (category: string, list: [id: string, label: Text, unit?: Unit, either?: boolean][]): MeatKind[] =>
  list.map(([id, label, unit = 'kg', either]) => ({ id, label, category, unit, either }));

export const MEAT_KINDS: MeatKind[] = [
  ...kinds('Beef', [
    ['beef-bone', 'Beef with bone'],
    ['beef-boneless', 'Beef without bone'],
    ['beef-mince', 'Beef mince'],
    ['beef-liver', 'Beef liver'],
    ['beef-kidney', 'Beef kidney'],
  ]),
  ...kinds('Goat', [
    ['goat-bone', 'Goat with bone'],
    ['goat-boneless', 'Goat without bone'],
    ['goat-mince', 'Goat mince'],
    ['goat-liver', 'Goat liver'],
    ['goat-kidney', 'Goat kidney'],
    ['goat-tripe', 'Goat tripe'],
    ['goat-stomach', 'Goat stomach'],
    ['goat-head', 'Goat head', 'piece', true],
    ['goat-brain', 'Goat brain', 'piece', true],
  ]),
  ...kinds('Camel', [
    ['camel-bone', 'Camel with bone'],
    ['camel-boneless', 'Camel without bone'],
    ['camel-mince', 'Camel mince'],
    ['camel-liver', 'Camel liver'],
  ]),
  ...kinds('Chicken', [
    ['whole-chicken', 'Whole chicken', 'piece', true],
    ['chicken-bone', 'Chicken with bone'],
    ['chicken-boneless', 'Chicken without bone'],
    ['chicken-wings', 'Chicken wings'],
    ['chicken-thighs', 'Chicken thighs'],
    ['chicken-breast', 'Chicken breast'],
    ['chicken-gizzards', 'Chicken gizzards'],
  ]),
  ...kinds('Fish & other', [
    ['fish', 'Fish', 'kg', true],
    ['duck-meat', 'Duck meat'],
    ['turkey-meat', 'Turkey meat'],
  ]),
  ...kinds('Milk', [
    ['camel-milk', 'Camel milk', 'litre'],
    ['cow-milk', 'Cow milk', 'litre'],
  ]),
];

export const MEAT_CATEGORIES = [...new Set(MEAT_KINDS.map((k) => k.category))];

const byId = new Map(MEAT_KINDS.map((k) => [k.id, k]));
export const meatKind = (id: string) => byId.get(id);

// A meat shop has the list's categories in its settings, and those go online
// (setMeatShop in src/meat/meatActions.ts). So every phone of the shop knows it
// sells meat. (Until the new shop is online, the answer on this phone counts.)
//
// What a meat shop never uses is left out there: yards and metres, barcodes,
// sacks, and the categories and pictures of other shops. Other shops keep it all.
// Only these are looked for, so a group added to the list later doesn't make
// older meat shops look like other shops. "Fish & other" is one of them because
// a big shop may well type Beef, Goat and Chicken itself, and must keep its barcodes.
const MARKS = ['Beef', 'Goat', 'Chicken', 'Fish & other'];
export const hasMeatMarks = (categories: string[]) => MARKS.every((c) => categories.includes(c));
export const isMeatShop = () => hasMeatMarks(shopCategories()) || savedSells() === 'meat';

// The shop's categories when it becomes a meat shop, or stops being one. Then
// the groups its products are in (`used`) stay, except the one that marks it.
export const withMeat = (categories: string[]) => [...new Set([...categories, ...MEAT_CATEGORIES])];
export const withoutMeat = (categories: string[], used: string[]) =>
  categories.filter((c) => !MEAT_CATEGORIES.includes(c) || (used.includes(c) && c !== 'Fish & other'));

// Should this shop be marked as a meat shop now? Yes when that was the answer
// on this phone, or when everything it sells is meat: shops from before the
// answer was saved online lost it when the owner logged in again.
type Sold = { name: string; category: string | null; unit: string | null };
export function shouldMarkMeat(categories: string[], products: Sold[], sells = savedSells()) {
  if (sells === 'all' || hasMeatMarks(categories)) return false;
  return sells === 'meat' || sellsOnlyMeat(products);
}
// Fish in the category Food may be a big shop's first product. But only a meat
// shop can sell by the litre, so there the name alone is enough.
function sellsOnlyMeat(products: Sold[]) {
  const litres = products.some((p) => p.unit === 'litre');
  const isMeat = (p: Sold) => MEAT_CATEGORIES.includes(p.category ?? '') || (litres && byId.has(photoForName(p.name)?.id ?? ''));
  return products.length > 0 && products.every(isMeat);
}

// Somali and English names, so the products follow the phone's language (foodNames.ts).
export const MEAT_NAMES = MEAT_KINDS.map((k): [so: string, en: string] => [SO[k.label], k.label]);

// "What do you sell?" as answered on this phone: at sign-up or on the empty
// Sell screen. Only needed until the shop has products.
export type Sells = 'meat' | 'all';
const SELLS_KEY = 'dukaan.sells';
const PRICES_KEY = 'dukaan.readyPrices'; // prices typed on the ready list, not saved yet
export const savedSells = () => localStorage.getItem(SELLS_KEY) as Sells | null;
export function saveSells(sells: Sells | null) {
  if (sells) localStorage.setItem(SELLS_KEY, sells);
  else localStorage.removeItem(SELLS_KEY);
}

// What was typed for one thing on the list.
export type ReadyPrice = { price: string; unit: Unit };
export function typedPrices(): Record<string, ReadyPrice> {
  try {
    return JSON.parse(localStorage.getItem(PRICES_KEY) ?? '{}');
  } catch {
    return {};
  }
}
export const keepTypedPrices = (prices: Record<string, ReadyPrice>) => localStorage.setItem(PRICES_KEY, JSON.stringify(prices));

// This phone goes to another shop.
export function forgetStartList() {
  saveSells(null);
  localStorage.removeItem(PRICES_KEY);
}

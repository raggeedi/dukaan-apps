import { getLang } from '../i18n/i18n';
import { MEAT_NAMES } from './meat';

// Common Somali restaurant foods with their English names. A dish whose
// name is one of these shows in the app's language: "Bariis" reads "Rice" in
// English, and a dish typed as "Rice" reads "Bariis" in Somali. Any other
// name is shown as the owner typed it. Foods with no English word (Canjeero,
// Suqaar, Muufo…) are not listed and keep their Somali name.
const FOODS: [so: string, en: string][] = [
  ['Bariis', 'Rice'],
  ['Baasto', 'Pasta'],
  ['Makaroni', 'Macaroni'],
  ['Hilib', 'Meat'],
  ['Hilib ari', 'Goat meat'],
  ['Hilib adhi', 'Goat meat'],
  ['Hilib geel', 'Camel meat'],
  ['Beer', 'Liver'],
  ['Digaag', 'Chicken'],
  ['Kalluun', 'Fish'],
  ['Baradho', 'Potatoes'],
  ['Baradho shiilan', 'Chips'],
  ['Sabaayad', 'Chapati'],
  ['Ukun', 'Eggs'],
  ['Sambuus', 'Sambusa'],
  ['Digir', 'Beans'],
  ['Cadas', 'Lentils'],
  ['Moos', 'Banana'],
  ['Timir', 'Dates'],
  ['Salaar', 'Salad'],
  ['Doolsho', 'Cake'],
  ['Shaah', 'Tea'],
  ['Shaah caano', 'Tea with milk'],
  ['Qaxwo', 'Coffee'],
  ['Caano', 'Milk'],
  ['Caano geel', 'Camel milk'],
  ['Cabitaan cambe', 'Mango juice'],
  ['Cabitaan afakaado', 'Avocado juice'],
  ['Cabitaan qare', 'Watermelon juice'],
  ['Cabitaan karkadeh', 'Hibiscus juice'],
  ['Biyo', 'Water'],
  ...MEAT_NAMES,
];

const key = (s: string) => s.trim().toLowerCase();
const TO_EN = new Map(FOODS.map(([so, en]) => [key(so), en]));
const TO_SO = new Map(FOODS.map(([so, en]) => [key(en), so]));

// The dish's name in the app's language, when it is a known food.
export function foodName(name: string | null): string {
  if (!name) return '';
  const k = key(name);
  return (getLang() === 'so' ? TO_SO.get(k) : TO_EN.get(k)) ?? name;
}

// The same as foodName, inside an SQL query: `column` (like "p.name") reads in
// the app's language. Build the query each time it runs (not once when the
// app starts), so it follows a change of language.
export function foodNameSql(column: string) {
  const map = getLang() === 'so' ? TO_SO : TO_EN;
  const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
  const whens = [...map].map(([from, to]) => `WHEN ${q(from)} THEN ${q(to)}`).join(' ');
  return `(CASE lower(trim(${column})) ${whens} ELSE ${column} END)`;
}

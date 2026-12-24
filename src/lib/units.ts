import { t } from '../i18n/i18n';
import { foodNameSql } from './foodNames';

// How a product is sold:
//   'piece' bread, soap, a whole rug: whole numbers
//   'kg'    maize, rice, flour by weight
//   'metre' cloth, cable, pipe by length
//   'yard'  carpet off the roll, cloth (1 yard is about 0.91 m)
//   'litre' fresh milk (offered in meat shops only)
// All but the piece are "measured": the price is for 1 kg / 1 metre / 1 yard / 1 litre,
// and stock and quantities can be fractions: 0.25 kg, ½ yard, 24.5 m.
//
// A restaurant uses 'kg' for food sold by the plate: rice, pasta and meat can
// be ¼, ½ or ¾ of a plate. There every screen says "plate" instead of "kg".

export type Unit = 'piece' | 'kg' | 'metre' | 'yard' | 'litre';
export const UNITS: Unit[] = ['piece', 'kg', 'metre', 'yard', 'litre'];
const MEASURED: string[] = UNITS.filter((u) => u !== 'piece');
// The same for SQL: p.unit IN ${MEASURED_SQL}
export const MEASURED_SQL = `(${MEASURED.map((u) => `'${u}'`).join(', ')})`;

// Sold in fractions (kg, metre, yard, litre)? Old products have no unit: pieces.
export const isMeasuredUnit = (unit: string | null | undefined) => !!unit && MEASURED.includes(unit);
export const isMeasured = (p: { unit?: string | null }) => isMeasuredUnit(p.unit);

// Set once by the app: is this business a restaurant? Then 'kg' reads "plate".
let plates = false;
export function setPlateMode(on: boolean) {
  plates = on;
}
export const isPlateMode = () => plates;

// The word after a quantity: "kg", "m", "L", "yard"/"yards", or "plate" in a restaurant.
export function unitWord(qty = 1, unit: string | null | undefined = 'kg') {
  if (unit === 'metre') return 'm';
  if (unit === 'litre') return 'L';
  if (unit === 'yard') return qty > 1 ? t('yards') : t('yard');
  return plates ? (qty > 1 ? t('plates') : t('plate')) : 'kg';
}

// Stock and typed weights are kept to 4 decimals (0.3333 kg), the same as online.
export const roundQty = (qty: number) => Math.round(qty * 10000) / 10000;

// SQL: a product's stock from the sum of its moves, to the 3 decimals the
// screens show. Three sales of a third of a kilo leave 0.0001 of 1 kg, which
// is "None left", not "Only 0 kg left".
export const onHandSql = (sum: string) => `ROUND(COALESCE(${sum}, 0), 3)`;

// SQL for a list of products AS p with their stock: join this and read ON_HAND.
// All moves are added up once. Joined to every move instead, a shop with half
// a year of sales waited 20 seconds for Sell and Stock.
export const STOCK_JOIN = 'LEFT JOIN (SELECT product_id, SUM(qty_change) AS qty FROM stock_moves GROUP BY product_id) stock ON stock.product_id = p.id';
export const ON_HAND = onHandSql('stock.qty');

// More than what is in stock, as far as the screens show?
export const moreThan = (qty: number, onHand: number) => Number(qty.toFixed(3)) > Number(onHand.toFixed(3));

// The most of one product that can be typed: the online database refuses
// 100 million, and nothing real comes near (a barcode typed as a count does).
export const MAX_QTY = 9_999_999;

// What is sold is kept to 8 decimals, also online: 10,000 of a 30,000 plate is
// 0.33333333, which comes back to exactly 10,000 (0.3333 made it 9,999).
export const exactQty = (qty: number) => Math.round(qty * 1e8) / 1e8;

// The money for one cart line, rounded to whole money units:
// 0.5 kg × 4,850 = 2,425. Pieces are already whole.
export const lineTotal = (qty: number, price: number) => Math.round(qty * price);

// How much money buys → how much of the product: 1,000 of maize at 3,000/kg = 0.33333333 kg.
export const qtyForMoney = (amount: number, pricePerUnit: number) => (pricePerUnit > 0 ? exactQty(amount / pricePerUnit) : 0);

// Plain amount with up to 3 decimals: 24.5 → "24.5 kg", 0.3333 → "0.333 kg".
export function measureText(qty: number, unit: string | null | undefined = 'kg') {
  // ("+ 0": a hair under nothing is "0 kg", not "-0 kg".)
  return `${(Number(qty.toFixed(3)) + 0).toLocaleString('en-US', { maximumFractionDigits: 3 })} ${unitWord(qty, unit)}`;
}

const FRACTIONS: Record<string, string> = { '0.25': '¼', '0.5': '½', '0.75': '¾' };

// Easy-to-read amount for the cart and receipts: 0.5 → "½ kg", 4.5 → "4½ yards",
// 0.3333 → "0.333 kg".
export function measureNice(qty: number, unit: string | null | undefined = 'kg') {
  const whole = Math.floor(qty);
  const frac = FRACTIONS[String(roundQty(qty - whole))];
  if (frac) return `${whole > 0 ? whole : ''}${frac} ${unitWord(qty, unit)}`;
  return measureText(qty, unit);
}

// Pieces are whole. Only an old sale can have a part of one: half a kilo of
// something that is now sold by the piece. It stays 0.5, not "1" or "0".
const pieces = (qty: number) => String(Number(qty.toFixed(3)));

// A quantity in words for any product: "3" for pieces, "½ kg", "4 yards".
export function qtyNice(qty: number, unit: string | null | undefined) {
  return isMeasuredUnit(unit) ? measureNice(qty, unit) : pieces(qty);
}

// "Stock left" for any product: "12" for pieces, "24.5 kg", "80 yards".
export function stockText(qty: number, unit: string | null | undefined) {
  return isMeasuredUnit(unit) ? measureText(qty, unit) : String(Math.round(qty));
}

// SQL that writes one sale line as "2× Bread", "½ kg Maize", "4 yards Carpet",
// or in a restaurant "1½ plates Rice", with a dish's name in the app's language.
// Use it inside a query that joins sale_items AS i with products AS p.
// (A function, so it follows plate mode and the language when the query is built.)
const sqlText = (s: string) => s.replace(/'/g, "''");
// "½", "1½", "0.333": the same easy-to-read amounts as measureNice.
const NICE_QTY_SQL = `(CASE round(i.qty - CAST(i.qty AS INTEGER), 4)
    WHEN 0.25 THEN (CASE WHEN i.qty >= 1 THEN CAST(CAST(i.qty AS INTEGER) AS TEXT) ELSE '' END) || '¼'
    WHEN 0.5 THEN (CASE WHEN i.qty >= 1 THEN CAST(CAST(i.qty AS INTEGER) AS TEXT) ELSE '' END) || '½'
    WHEN 0.75 THEN (CASE WHEN i.qty >= 1 THEN CAST(CAST(i.qty AS INTEGER) AS TEXT) ELSE '' END) || '¾'
    ELSE printf('%g', round(i.qty, 3)) END)`;
const unitWordSql = (unit: string) =>
  `(CASE WHEN i.qty > 1 THEN '${sqlText(unitWord(2, unit))}' ELSE '${sqlText(unitWord(1, unit))}' END)`;
// (Items brought back are saved below zero; they read the same.)
export const itemLabelSql = () => itemLabel().replaceAll('i.qty', 'abs(i.qty)');
const itemLabel = () =>
  `(CASE WHEN p.unit IN ${MEASURED_SQL} THEN ${NICE_QTY_SQL} || ' ' ||
           (CASE p.unit WHEN 'kg' THEN ${unitWordSql('kg')} WHEN 'metre' THEN 'm' WHEN 'litre' THEN 'L' ELSE ${unitWordSql('yard')} END) || ' '
         ELSE (CASE WHEN i.qty = CAST(i.qty AS INTEGER) THEN printf('%d× ', i.qty) ELSE printf('%g× ', round(i.qty, 3)) END) END || ${foodNameSql('p.name')})`;

// ---- Sacks ----
// Flour, rice and sugar arrive in sacks. A kiish is 50 kg, half a kiish 25 kg.
export const SACKS = [
  { id: 'kiish', label: '1 kiish', kg: 50 },
  { id: 'half', label: '½ kiish', kg: 25 },
] as const;

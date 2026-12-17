import { t } from '../i18n/i18n';

// How a product is sold:
//   'piece' bread, soap, a whole rug: whole numbers
//   'kg'    maize, rice, flour by weight
//   'metre' cloth, cable, pipe by length
//   'yard'  carpet off the roll, cloth (1 yard is about 0.91 m)
// kg, metre and yard are "measured": the price is for 1 kg / 1 metre / 1 yard,
// and stock and quantities can be fractions: 0.25 kg, ½ yard, 24.5 m.
//
// A restaurant uses 'kg' for food sold by the plate: rice, pasta and meat can
// be ¼, ½ or ¾ of a plate. There every screen says "plate" instead of "kg".

export type Unit = 'piece' | 'kg' | 'metre' | 'yard';
export const UNITS: Unit[] = ['piece', 'kg', 'metre', 'yard'];

// Sold in fractions (kg, metre, yard)? Old products have no unit: pieces.
export const isMeasuredUnit = (unit: string | null | undefined) => unit === 'kg' || unit === 'metre' || unit === 'yard';
export const isMeasured = (p: { unit?: string | null }) => isMeasuredUnit(p.unit);

// Set once by the app: is this business a restaurant? Then 'kg' reads "plate".
let plates = false;
export function setPlateMode(on: boolean) {
  plates = on;
}
export const isPlateMode = () => plates;

// The word after a quantity: "kg", "m", "yard"/"yards", or "plate" in a restaurant.
export function unitWord(qty = 1, unit: string | null | undefined = 'kg') {
  if (unit === 'metre') return 'm';
  if (unit === 'yard') return qty > 1 ? t('yards') : t('yard');
  return plates ? (qty > 1 ? t('plates') : t('plate')) : 'kg';
}

// Quantities are kept to 4 decimals (0.3333 kg), the same as online.
export const roundQty = (qty: number) => Math.round(qty * 10000) / 10000;

// The money for one cart line, rounded to whole money units:
// 0.5 kg × 4,850 = 2,425. Pieces are already whole.
export const lineTotal = (qty: number, price: number) => Math.round(qty * price);

// How much money buys → how much of the product: 1,000 of maize at 3,000/kg = 0.3333 kg.
export const qtyForMoney = (amount: number, pricePerUnit: number) => (pricePerUnit > 0 ? roundQty(amount / pricePerUnit) : 0);

// Plain amount with up to 3 decimals: 24.5 → "24.5 kg", 0.3333 → "0.333 kg".
export function measureText(qty: number, unit: string | null | undefined = 'kg') {
  return `${Number(qty.toFixed(3)).toLocaleString('en-US', { maximumFractionDigits: 3 })} ${unitWord(qty, unit)}`;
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

// A quantity in words for any product: "3" for pieces, "½ kg", "4 yards".
export function qtyNice(qty: number, unit: string | null | undefined) {
  return isMeasuredUnit(unit) ? measureNice(qty, unit) : String(Math.round(qty));
}

// "Stock left" for any product: "12" for pieces, "24.5 kg", "80 yards".
export function stockText(qty: number, unit: string | null | undefined) {
  return isMeasuredUnit(unit) ? measureText(qty, unit) : String(Math.round(qty));
}

// SQL that writes one sale line as "2× Bread", "0.5 kg Maize", "4 yard Carpet".
// Use it inside a query that joins sale_items AS i with products AS p.
// (A function, so a restaurant gets "0.5 plate" instead of "0.5 kg".)
const sqlText = (s: string) => s.replace(/'/g, "''");
export const itemLabelSql = () =>
  `(CASE WHEN p.unit = 'kg' THEN printf('%g ${sqlText(unitWord())} ', round(i.qty, 3))
         WHEN p.unit = 'metre' THEN printf('%g m ', round(i.qty, 3))
         WHEN p.unit = 'yard' THEN printf('%g ${sqlText(t('yard'))} ', round(i.qty, 3))
         ELSE printf('%d× ', i.qty) END || p.name)`;

// ---- Sacks ----
// Flour, rice and sugar arrive in sacks. A kiish is 50 kg, half a kiish 25 kg.
export const SACKS = [
  { id: 'kiish', label: '1 kiish', kg: 50 },
  { id: 'half', label: '½ kiish', kg: 25 },
] as const;

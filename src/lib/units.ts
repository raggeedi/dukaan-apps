// Products are sold by the piece (bread, soap) or by weight in kg (maize, rice).
// A kg product's price is the price for 1 kg, and its stock and quantities
// can be fractions: 0.25 kg, 0.5 kg, 24.5 kg.

export type Unit = 'piece' | 'kg';

// Old products have no unit saved: they are sold by the piece.
export const isKg = (p: { unit?: string | null }) => p.unit === 'kg';

// Quantities are kept to 4 decimals (0.3333 kg), the same as online.
export const roundQty = (qty: number) => Math.round(qty * 10000) / 10000;

// The money for one cart line, rounded to whole money units:
// 0.5 kg × 4,850 = 2,425. Pieces are already whole.
export const lineTotal = (qty: number, price: number) => Math.round(qty * price);

// How much a weight costs → how many kg: UGX 1,000 of maize at 3,000/kg = 0.3333 kg.
export const kgForMoney = (amount: number, pricePerKg: number) => (pricePerKg > 0 ? roundQty(amount / pricePerKg) : 0);

// Plain kg with up to 3 decimals: 24.5 → "24.5 kg", 0.3333 → "0.333 kg".
export function kgText(qty: number) {
  return `${Number(qty.toFixed(3)).toLocaleString('en-US', { maximumFractionDigits: 3 })} kg`;
}

const FRACTIONS: Record<string, string> = { '0.25': '¼', '0.5': '½', '0.75': '¾' };

// Easy-to-read kg for the cart and receipts: 0.5 → "½ kg", 1.25 → "1¼ kg",
// 0.3333 → "0.333 kg".
export function kgNice(qty: number) {
  const whole = Math.floor(qty);
  const frac = FRACTIONS[String(roundQty(qty - whole))];
  if (frac) return `${whole > 0 ? whole : ''}${frac} kg`;
  return kgText(qty);
}

// A quantity in words for any product: "3" for pieces, "½ kg" for kg.
export function qtyNice(qty: number, unit: string | null | undefined) {
  return unit === 'kg' ? kgNice(qty) : String(Math.round(qty));
}

// "Stock left" for any product: "12" for pieces, "24.5 kg" for kg.
export function stockText(qty: number, unit: string | null | undefined) {
  return unit === 'kg' ? kgText(qty) : String(Math.round(qty));
}

// SQL that writes one sale line as "2× Bread" or "0.5 kg Maize".
// Use it inside a query that joins sale_items AS i with products AS p.
export const ITEM_LABEL_SQL = `(CASE WHEN p.unit = 'kg' THEN printf('%g kg ', round(i.qty, 3)) ELSE printf('%d× ', i.qty) END || p.name)`;

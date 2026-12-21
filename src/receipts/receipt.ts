import { db, shopId } from '../db/database';
import { currencyCode, decimalsOf, formatMoney, moneyNumber } from '../lib/money';
import { methodInfo } from '../lib/payments';
import { foodName } from '../lib/foodNames';
import { lineTotal, qtyNice, isMeasuredUnit } from '../lib/units';
import { staffName } from '../lib/staffName';
import { t, tWord } from '../i18n/i18n';
import { USED_CREDIT } from '../sales/saleMoney';
import { receiptSettings, type ReceiptSettings } from './receiptSettings';

// One sale, ready to print or send: everything a receipt shows.
export type Receipt = {
  code: string; // short number to find the sale again: "4F2A9C"
  shopName: string;
  phone: string;
  footer: string;
  time: Date;
  staff: string;
  customerName: string | null;
  customerPhone: string | null;
  lines: { name: string; qty: string; measured: boolean; unitPrice: number; total: number }[];
  total: number;
  method: string; // "Cash", "Zaad" ...
  // Paid in other money (Sh.SL in a dollar shop): which, and how much of it.
  paidCurrency: string | null;
  paidAmount: number | null;
  cashGiven: number | null; // handed over: cash, or a part paid by phone money (in paidCurrency when set)
  change: number; // handed back (in paidCurrency when set)
  bookChange: number; // new in the book: + you demand it from the client, − the client demands it
  creditUsed?: number; // the client's own money (left before) used up on this sale
};

type SaleRow = {
  id: string;
  total: number;
  paid_by: string | null;
  paid_currency: string | null;
  paid_amount: number | null;
  paid_rate: number | null;
  cash_given: number | null;
  change_given: number | null;
  book_change: number | null;
  created_at: string;
  customer_name: string | null;
  customer_phone: string | null;
  staff_name: string | null;
};

// The short code on a receipt: the start of the sale's id, which is unique
// enough to tell the sales of one shop apart and needs no counter (two phones
// selling offline at once can't make the same number).
export const receiptCode = (saleId: string) => saleId.replace(/-/g, '').slice(0, 6).toUpperCase();

// A shop-money amount (minor units) → the same in other money at the sale's
// rate ("1 of the shop's money = this many"), in that money's minor units.
export function inPaidMoney(amount: number, main: string, paid: string, rate: number) {
  return Math.round((amount / 10 ** decimalsOf(main)) * rate * 10 ** decimalsOf(paid));
}

// Reads one saved sale from the phone's database and builds its receipt.
export async function loadReceipt(saleId: string, settings: ReceiptSettings = receiptSettings()): Promise<Receipt | null> {
  const sale = await db.getOptional<SaleRow>(
    `SELECT s.*, c.name AS customer_name, c.phone AS customer_phone, st.name AS staff_name
     FROM sales s LEFT JOIN customers c ON c.id = s.customer_id LEFT JOIN staff st ON st.id = s.staff_id
     WHERE s.id = ?`,
    [saleId],
  );
  if (!sale) return null;
  const items = await db.getAll<{ qty: number; unit_price: number; name: string | null; unit: string | null }>(
    `SELECT i.qty, i.unit_price, p.name, p.unit FROM sale_items i LEFT JOIN products p ON p.id = i.product_id
     WHERE i.sale_id = ? ORDER BY p.name`,
    [saleId],
  );
  const shop = await db.getOptional<{ name: string | null }>('SELECT name FROM shops ORDER BY id = ? DESC LIMIT 1', [shopId()]);
  // The client's own money used up on this sale: not "still to pay".
  const used = await db.get<{ used: number }>(
    'SELECT COALESCE(SUM(amount), 0) AS used FROM credit_entries WHERE sale_id = ? AND paid_by = ?',
    [saleId, USED_CREDIT],
  );
  const main = currencyCode();
  const foreign = sale.paid_currency && sale.paid_rate ? sale.paid_currency : null;
  const toPaid = (n: number) => (foreign ? inPaidMoney(n, main, foreign, sale.paid_rate!) : n);
  return {
    code: receiptCode(sale.id),
    shopName: shop?.name || t('My Shop'),
    phone: settings.phone,
    footer: settings.footer,
    time: new Date(sale.created_at.replace(' ', 'T').replace(/Z$/, '') + 'Z'),
    staff: sale.staff_name ? staffName(sale.staff_name) : '',
    customerName: sale.customer_name,
    customerPhone: sale.customer_phone,
    lines: items.map((i) => ({
      name: foodName(i.name) || '?',
      qty: qtyNice(i.qty, i.unit),
      measured: isMeasuredUnit(i.unit),
      unitPrice: i.unit_price,
      total: lineTotal(i.qty, i.unit_price),
    })),
    total: sale.total,
    method: tWord(methodInfo(sale.paid_by)?.label ?? 'Cash'),
    paidCurrency: foreign,
    paidAmount: foreign ? sale.paid_amount : null,
    // For a sale in other money, cash_given was saved in the shop's money;
    // paid_amount is what was really handed over in the other money.
    // Phone money also saves cash_given when a client paid only part of the bill.
    cashGiven: sale.paid_by === 'cash' || sale.cash_given != null ? (foreign ? sale.paid_amount : sale.cash_given) : null,
    change: toPaid(sale.change_given ?? 0),
    bookChange: (sale.book_change ?? 0) - used.used,
    creditUsed: used.used,
  };
}

// ---- The receipt as rows, drawn the same way on paper, on screen and in PDF ----
export type Row =
  | { kind: 'title'; text: string }
  | { kind: 'center'; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'pair'; left: string; right: string; bold?: boolean }
  | { kind: 'rule' };

const two = (n: number) => String(n).padStart(2, '0');
export const receiptDate = (d: Date) =>
  `${two(d.getDate())}/${two(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)} ${two(d.getHours())}:${two(d.getMinutes())}`;

export function receiptRows(r: Receipt): Row[] {
  const rows: Row[] = [{ kind: 'title', text: r.shopName }];
  if (r.phone) rows.push({ kind: 'center', text: r.phone });
  rows.push({ kind: 'rule' });
  rows.push({ kind: 'pair', left: `${t('Receipt')} ${r.code}`, right: receiptDate(r.time) });
  if (r.staff) rows.push({ kind: 'text', text: `${t('Cashier')}: ${r.staff}` });
  if (r.customerName) rows.push({ kind: 'text', text: `${t('Client')}: ${r.customerName}` });
  rows.push({ kind: 'rule' });
  for (const l of r.lines) {
    rows.push({ kind: 'text', text: l.name });
    // "  2 x 1.50" or "  ½ kg x 4.85" (price of one, or of 1 kg/m/yard)
    rows.push({ kind: 'pair', left: `  ${l.qty} x ${money(l.unitPrice, null, false)}`, right: money(l.total, null, false) });
  }
  rows.push({ kind: 'rule' });
  rows.push({ kind: 'pair', left: t('Total').toUpperCase(), right: money(r.total), bold: true });
  if (r.paidCurrency && r.paidAmount != null) {
    rows.push({ kind: 'pair', left: r.method, right: money(r.paidAmount, r.paidCurrency) });
  } else if (r.cashGiven == null) {
    rows.push({ kind: 'pair', left: t('Paid with'), right: r.method });
  }
  if (r.cashGiven != null) {
    if (!r.paidCurrency) rows.push({ kind: 'pair', left: r.method, right: money(r.cashGiven) });
    if (r.change > 0) rows.push({ kind: 'pair', left: t('Change given'), right: money(r.change, r.paidCurrency) });
  }
  if (r.creditUsed) rows.push({ kind: 'pair', left: t('Your money with the shop'), right: money(-r.creditUsed) });
  if (r.bookChange > 0) rows.push({ kind: 'pair', left: t('Still to pay'), right: money(r.bookChange) });
  if (r.bookChange < 0) rows.push({ kind: 'pair', left: t('Left with the shop'), right: money(-r.bookChange) });
  if (r.footer) {
    rows.push({ kind: 'rule' });
    rows.push({ kind: 'center', text: r.footer });
  }
  return rows;
}

// "$6.50" / "UGX 5,500"; without the sign for the item lines (shorter on paper).
function money(amount: number, code: string | null = null, sign = true) {
  const c = code ?? currencyCode();
  if (sign) return formatMoney(amount, c);
  return (amount < 0 ? '-' : '') + moneyNumber(Math.abs(amount), c);
}

// ---- The same receipt as a WhatsApp message ----
// *bold* is WhatsApp's own way to write bold.
export function receiptMessage(r: Receipt): string {
  const out = [`*${r.shopName}* 🧾`, `${t('Receipt')} ${r.code} · ${receiptDate(r.time)}`, ''];
  for (const l of r.lines) out.push(`${l.measured ? `${l.qty} ` : `${l.qty}× `}${l.name}  ${money(l.total)}`);
  out.push('', `*${t('Total')}: ${money(r.total)}*`);
  const pay: string[] = [];
  if (r.paidCurrency && r.paidAmount != null) pay.push(`${r.method} ${money(r.paidAmount, r.paidCurrency)}`);
  else if (r.cashGiven != null) pay.push(`${r.method} ${money(r.cashGiven)}`);
  else pay.push(`${t('Paid with')} ${r.method}`);
  if (r.change > 0) pay.push(`${t('Change given')} ${money(r.change, r.paidCurrency)}`);
  out.push(pay.join(' · '));
  if (r.creditUsed) out.push(`${t('Your money with the shop')}: ${money(-r.creditUsed)}`);
  if (r.bookChange > 0) out.push(`${t('Still to pay')}: ${money(r.bookChange)}`);
  if (r.bookChange < 0) out.push(`${t('Left with the shop')}: ${money(-r.bookChange)}`);
  if (r.footer || r.phone) out.push('');
  if (r.footer) out.push(r.footer);
  if (r.phone) out.push(r.phone);
  return out.join('\n');
}

// wa.me opens WhatsApp with the message typed. With a number (made by
// whatsAppNumber in customers/creditReminder.ts) it goes to that person,
// without one the cashier picks who in WhatsApp.
export function whatsAppLink(message: string, number = '') {
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

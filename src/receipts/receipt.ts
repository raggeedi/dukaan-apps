import { db, shopId } from '../db/database';
import { currencyCode, decimalsOf, formatMoney, moneyNumber } from '../lib/money';
import { methodInfo } from '../lib/payments';
import { foodName } from '../lib/foodNames';
import { lineTotal, qtyNice, isMeasuredUnit } from '../lib/units';
import { staffName } from '../lib/staffName';
import { t, tWord } from '../i18n/i18n';
import { USED_CREDIT } from '../sales/saleMoney';
import { orderName, sameDish } from '../restaurant/orderActions';
import { receiptSettings, type ReceiptSettings } from './receiptSettings';

// One sale, ready to print or send: everything a receipt shows.
export type Receipt = {
  code: string; // short number to find the sale again: "4F2A9C" (empty on a bill)
  bill?: boolean; // a restaurant's bill: what the table has to pay, not paid yet
  restaurant?: boolean; // a restaurant says Waiter where a shop says Cashier
  table?: string | null; // restaurant: the order it is for, "Table 4" or "blue shirt"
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
  // Paid together with cash: the part that came by mobile money, and how.
  // method, cashGiven and paidAmount are then the cash part.
  mobile?: { method: string; amount: number } | null;
  cashGiven: number | null; // handed over: cash, or a part paid by phone money (in paidCurrency when set)
  change: number; // handed back (in paidCurrency when set)
  bookChange: number; // new in the book: + you demand it from the client, − the client demands it
  creditUsed?: number; // the client's own money (left before) used up on this sale
  cancelled?: Date | null; // when the whole sale was cancelled
  left?: number; // items brought back: what the sale comes to now
  back?: ReceiptBack[]; // the times items were brought back
};
export type ReceiptBack = {
  time: Date;
  lines: { name: string; qty: string; measured: boolean; total: number }[];
  mistake?: boolean; // written by mistake: nobody brought anything back
  given: string; // "UGX 9,000", empty when no money was given back
  method: string;
  givenMobile?: { method: string; amount: number } | null; // the part given back by phone, when it was both
  offBook: number; // taken off what the client owed
  kept: number; // kept with the shop for them
};

type SaleRow = {
  id: string;
  total: number;
  paid_by: string | null;
  paid_currency: string | null;
  paid_amount: number | null;
  paid_rate: number | null;
  cash_given: number | null;
  mobile_by: string | null;
  mobile_amount: number | null;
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
  const items = await db.getAll<ItemRow>(
    `SELECT i.qty, i.unit_price, p.name, p.unit FROM sale_items i LEFT JOIN products p ON p.id = i.product_id
     WHERE i.sale_id = ? ORDER BY p.name`,
    [saleId],
  );
  const shop = await currentShop();
  // A restaurant order that was paid: its table, and the waiter who took it.
  const order = await db.getOptional<OrderRow>(
    `SELECT o.label, o.number, st.name AS staff_name
     FROM orders o LEFT JOIN staff st ON st.id = o.staff_id WHERE o.sale_id = ?`,
    [saleId],
  );
  // The client's own money used up on this sale: not demanded.
  const used = await db.get<{ used: number }>(
    'SELECT COALESCE(SUM(amount), 0) AS used FROM credit_entries WHERE sale_id = ? AND paid_by = ?',
    [saleId, USED_CREDIT],
  );
  const back = await loadBack(saleId);
  const main = currencyCode();
  const foreign = sale.paid_currency && sale.paid_rate ? sale.paid_currency : null;
  // Change in other money is what was handed over less the bill in that money,
  // as the checkout showed it. The change saved in dollars is only whole
  // cents: Sh.SL 40,820 came back as 40,800, and the receipt didn't add up.
  const saved = sale.change_given ?? 0;
  const change =
    foreign && saved > 0 && sale.paid_amount != null
      ? Math.max(0, sale.paid_amount - inPaidMoney(sale.total - used.used - (sale.mobile_amount ?? 0), main, foreign, sale.paid_rate!))
      : saved;
  return {
    code: receiptCode(sale.id),
    restaurant: shop.restaurant,
    table: order && orderName(order),
    shopName: shop.name,
    phone: settings.phone,
    footer: settings.footer,
    time: dbTime(sale.created_at),
    staff: order ? waiterName(order) : sale.staff_name ? staffName(sale.staff_name) : '',
    customerName: sale.customer_name,
    customerPhone: sale.customer_phone,
    lines: items.map(receiptLine),
    total: sale.total,
    method: tWord(methodInfo(sale.paid_by)?.label ?? 'Cash'),
    mobile: mobilePart(sale),
    paidCurrency: foreign,
    paidAmount: foreign ? sale.paid_amount : null,
    // For a sale in other money, cash_given was saved in the shop's money;
    // paid_amount is what was really handed over in the other money.
    // Phone money also saves cash_given when a client paid only part of the bill.
    cashGiven: sale.paid_by === 'cash' || sale.cash_given != null ? (foreign ? sale.paid_amount : sale.cash_given) : null,
    change,
    bookChange: (sale.book_change ?? 0) - used.used,
    creditUsed: used.used,
    back: back.back,
    cancelled: back.cancelled,
    left: back.back.length ? sale.total + back.total : undefined,
  };
}

// The part of a sale paid (or given back) by phone next to cash.
const mobilePart = (s: { mobile_by: string | null; mobile_amount: number | null }) =>
  s.mobile_by && s.mobile_amount ? { method: tWord(methodInfo(s.mobile_by)?.label ?? ''), amount: Math.abs(s.mobile_amount) } : null;

// The rows that took this sale back (sales/saveReturn.ts), oldest first.
async function loadBack(saleId: string) {
  const rows = await db.getAll<{
    id: string; total: number; book_change: number | null; return_all: number | null; paid_by: string | null;
    mobile_by: string | null; mobile_amount: number | null;
    paid_currency: string | null; paid_amount: number | null; created_at: string; off_book: number; return_reason: string | null;
  }>(
    `SELECT r.*, COALESCE(-(SELECT SUM(amount) FROM credit_entries e WHERE e.sale_id = r.id AND e.paid_by IS NULL), 0) AS off_book
     FROM sales r WHERE r.returns_sale_id = ? ORDER BY julianday(r.created_at)`,
    [saleId],
  );
  const back: ReceiptBack[] = [];
  for (const r of rows) {
    const items = await db.getAll<ItemRow>(
      `SELECT -i.qty AS qty, i.unit_price, p.name, p.unit FROM sale_items i LEFT JOIN products p ON p.id = i.product_id
       WHERE i.sale_id = ? ORDER BY p.name`,
      [r.id],
    );
    const givenMobile = mobilePart(r);
    const given = (r.book_change ?? 0) - r.total - (givenMobile?.amount ?? 0);
    back.push({
      time: dbTime(r.created_at),
      mistake: r.return_reason === 'mistake',
      lines: items.map(receiptLine),
      given: given <= 0 ? '' : r.paid_currency && r.paid_amount ? formatMoney(-r.paid_amount, r.paid_currency) : formatMoney(given),
      method: tWord(methodInfo(r.paid_by)?.label ?? 'Cash'),
      givenMobile,
      offBook: r.off_book,
      kept: -(r.book_change ?? 0) - r.off_book,
    });
  }
  const whole = rows.find((r) => r.return_all === 1);
  return { back, total: rows.reduce((sum, r) => sum + r.total, 0), cancelled: whole ? dbTime(whole.created_at) : null };
}

const dbTime = (text: string) => new Date(text.replace(' ', 'T').replace(/Z$/, '') + 'Z');

type ItemRow = { qty: number; unit_price: number; name: string | null; unit: string | null };
type OrderRow = { label: string | null; number: number | null; staff_name: string | null };

const receiptLine = (i: ItemRow) => ({
  name: foodName(i.name) || '?',
  qty: qtyNice(i.qty, i.unit),
  measured: isMeasuredUnit(i.unit),
  unitPrice: i.unit_price,
  total: lineTotal(i.qty, i.unit_price),
});

const waiterName = (o: OrderRow) => (o.staff_name ? staffName(o.staff_name) : t('Owner'));

async function currentShop() {
  const shop = await db.getOptional<{ name: string | null; business_type: string | null }>(
    'SELECT name, business_type FROM shops ORDER BY id = ? DESC LIMIT 1',
    [shopId()],
  );
  return { name: shop?.name || t('My Shop'), restaurant: shop?.business_type === 'restaurant' };
}

// The bill of an order still waiting to pay: what the table has to pay now.
// Nothing is saved; dishes taken off the order are not on it.
export async function loadBill(orderId: string, settings: ReceiptSettings = receiptSettings()): Promise<Receipt | null> {
  const order = await db.getOptional<OrderRow>(
    `SELECT o.label, o.number, st.name AS staff_name
     FROM orders o LEFT JOIN staff st ON st.id = o.staff_id WHERE o.id = ?`,
    [orderId],
  );
  if (!order) return null;
  const items = await db.getAll<ItemRow & { id: string; product_id: string }>(
    `SELECT i.id, i.product_id, i.qty, i.unit_price, p.name, p.unit FROM order_items i LEFT JOIN products p ON p.id = i.product_id
     WHERE i.order_id = ? AND i.removed_at IS NULL ORDER BY datetime(i.created_at)`,
    [orderId],
  );
  const shop = await currentShop();
  const lines = sameDish(items).map(receiptLine);
  return {
    code: '',
    bill: true,
    restaurant: true,
    table: orderName(order),
    shopName: shop.name,
    phone: settings.phone,
    footer: settings.footer,
    time: new Date(),
    staff: waiterName(order),
    customerName: null,
    customerPhone: null,
    lines,
    total: lines.reduce((sum, l) => sum + l.total, 0),
    method: '',
    paidCurrency: null,
    paidAmount: null,
    cashGiven: null,
    change: 0,
    bookChange: 0,
  };
}

// ---- The receipt as rows, drawn the same way on paper, on screen and in PDF ----
export type Row =
  | { kind: 'title'; text: string }
  | { kind: 'center'; text: string }
  | { kind: 'text'; text: string; bold?: boolean }
  | { kind: 'pair'; left: string; right: string; bold?: boolean }
  | { kind: 'rule' };

const two = (n: number) => String(n).padStart(2, '0');
export const receiptDate = (d: Date) =>
  `${two(d.getDate())}/${two(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)} ${two(d.getHours())}:${two(d.getMinutes())}`;

// Over items taken off the sale: the customer brought them back, or they were
// written by mistake.
const backTitle = (b: ReceiptBack) => (b.mistake ? t('Wrong sale') : t('Brought back'));

export function receiptRows(r: Receipt): Row[] {
  const rows: Row[] = [{ kind: 'title', text: r.shopName }];
  if (r.phone) rows.push({ kind: 'center', text: r.phone });
  rows.push({ kind: 'rule' });
  if (r.bill) rows.push({ kind: 'pair', left: r.table ?? t('Bill'), right: receiptDate(r.time), bold: true });
  else rows.push({ kind: 'pair', left: `${t('Receipt')} ${r.code}`, right: receiptDate(r.time) });
  const staff = r.staff && `${r.restaurant ? t('Waiter') : t('Cashier')}: ${r.staff}`;
  if (r.table && !r.bill) rows.push({ kind: 'text', text: [r.table, staff].filter(Boolean).join(' · '), bold: true });
  else if (staff) rows.push({ kind: 'text', text: staff });
  if (r.customerName) rows.push({ kind: 'text', text: `${t('Client')}: ${r.customerName}` });
  rows.push({ kind: 'rule' });
  for (const l of r.lines) {
    rows.push({ kind: 'text', text: l.name });
    // "  2 x 1.50" or "  ½ kg x 4.85" (price of one, or of 1 kg/m/yard)
    rows.push({ kind: 'pair', left: `  ${l.qty} x ${money(l.unitPrice, null, false)}`, right: money(l.total, null, false) });
  }
  rows.push({ kind: 'rule' });
  if (r.bill) {
    rows.push({ kind: 'pair', left: t('To pay').toUpperCase(), right: money(r.total), bold: true });
    rows.push({ kind: 'rule' });
    rows.push({ kind: 'center', text: t('NOT PAID YET') });
    return rows;
  }
  // The three amounts a customer looks for: the bill, what was paid, and what
  // the shop still demands.
  rows.push({ kind: 'pair', left: t('Bill').toUpperCase(), right: money(r.total), bold: true });
  const paid = paidNow(r);
  if (r.mobile) rows.push({ kind: 'pair', left: `${t('Paid')} - ${r.mobile.method}`, right: money(r.mobile.amount) });
  rows.push({ kind: 'pair', left: [t('Paid'), paid.method].filter(Boolean).join(' - '), right: paid.amount });
  if (r.change > 0) rows.push({ kind: 'pair', left: t('Change given'), right: money(r.change, r.paidCurrency) });
  if (r.creditUsed) rows.push({ kind: 'pair', left: t('Your money with the shop'), right: money(-r.creditUsed) });
  if (r.bookChange > 0) rows.push({ kind: 'pair', left: t('Demand').toUpperCase(), right: money(r.bookChange), bold: true });
  if (r.bookChange < 0) rows.push({ kind: 'pair', left: t('Left with the shop'), right: money(-r.bookChange) });
  for (const b of r.back ?? []) {
    rows.push({ kind: 'rule' });
    // Cancelled at once: the items above say what it was.
    const allAtOnce = r.cancelled && r.back!.length === 1;
    if (!allAtOnce) {
      rows.push({ kind: 'pair', left: backTitle(b).toUpperCase(), right: receiptDate(b.time), bold: true });
      for (const l of b.lines) rows.push({ kind: 'pair', left: `  ${l.qty}${l.measured ? '' : ' x'} ${l.name}`, right: money(-l.total, null, false) });
    }
    if (allAtOnce) {
      rows.push({ kind: 'title', text: t('Cancelled') });
      rows.push({ kind: 'center', text: receiptDate(b.time) });
    }
    if (b.offBook > 0) rows.push({ kind: 'pair', left: t('Taken off the credit'), right: money(b.offBook) });
    if (b.kept > 0) rows.push({ kind: 'pair', left: t('Left with the shop'), right: money(b.kept) });
    if (b.givenMobile) rows.push({ kind: 'pair', left: `${t('Given back')} - ${b.givenMobile.method}`, right: money(b.givenMobile.amount) });
    if (b.given) rows.push({ kind: 'pair', left: `${t('Given back')} - ${b.method}`, right: b.given });
  }
  if (r.cancelled && r.back!.length > 1) {
    rows.push({ kind: 'rule' });
    rows.push({ kind: 'title', text: t('Cancelled') });
  } else if (!r.cancelled && r.left != null) {
    rows.push({ kind: 'rule' });
    rows.push({ kind: 'pair', left: t('New total').toUpperCase(), right: money(r.left), bold: true });
    if (r.bookChange > 0) rows.push({ kind: 'pair', left: t('Demand').toUpperCase(), right: money(demandNow(r)), bold: true });
  }
  if (r.footer) {
    rows.push({ kind: 'rule' });
    rows.push({ kind: 'center', text: r.footer });
  }
  return rows;
}

// What came in with the sale, and how. Nothing came (all on credit): no method.
function paidNow(r: Receipt) {
  if (r.paidCurrency && r.paidAmount != null) return { amount: money(r.paidAmount, r.paidCurrency), method: r.paidAmount ? r.method : '' };
  // Phone money for the whole bill saves no amount: it is the bill, less the
  // client's own money used and what they did not pay.
  const amount = r.cashGiven ?? Math.max(0, r.total - (r.creditUsed ?? 0) - r.bookChange);
  return { amount: money(amount), method: amount ? r.method : '' };
}

// Still demanded for this sale after items were brought back.
const demandNow = (r: Receipt) => Math.max(0, r.bookChange - (r.back ?? []).reduce((sum, b) => sum + b.offBook, 0));

// "$6.50" / "UGX 5,500"; without the sign for the item lines (shorter on paper).
function money(amount: number, code: string | null = null, sign = true) {
  const c = code ?? currencyCode();
  if (sign) return formatMoney(amount, c);
  return (amount < 0 ? '-' : '') + moneyNumber(Math.abs(amount), c);
}

// ---- The same receipt as a WhatsApp message ----
// *bold* is WhatsApp's own way to write bold.
export function receiptMessage(r: Receipt): string {
  const out = [`*${r.shopName}* 🧾`, `${r.bill ? t('Bill') : `${t('Receipt')} ${r.code}`} · ${receiptDate(r.time)}`];
  if (r.table) out.push([r.table, r.staff && `${t('Waiter')}: ${r.staff}`].filter(Boolean).join(' · '));
  out.push('');
  for (const l of r.lines) out.push(`${l.measured ? `${l.qty} ` : `${l.qty}× `}${l.name}  ${money(l.total)}`);
  if (r.bill) {
    out.push('', `*${t('To pay')}: ${money(r.total)}*`, t('NOT PAID YET'));
    if (r.phone) out.push('', r.phone);
    return out.join('\n');
  }
  const paid = paidNow(r);
  out.push('', `*${t('Bill')}: ${money(r.total)}*`);
  if (r.mobile) out.push(`${t('Paid')}: ${money(r.mobile.amount)} · ${r.mobile.method}`);
  out.push(`${t('Paid')}: ${[paid.amount, paid.method].filter(Boolean).join(' · ')}`);
  if (r.change > 0) out.push(`${t('Change given')}: ${money(r.change, r.paidCurrency)}`);
  if (r.creditUsed) out.push(`${t('Your money with the shop')}: ${money(-r.creditUsed)}`);
  if (r.bookChange > 0) out.push(`*${t('Demand')}: ${money(r.bookChange)}*`);
  if (r.bookChange < 0) out.push(`${t('Left with the shop')}: ${money(-r.bookChange)}`);
  for (const b of r.back ?? []) {
    out.push('', r.cancelled && r.back!.length === 1 ? `❌ *${t('Cancelled').toUpperCase()}* · ${receiptDate(b.time)}` : `↩️ *${backTitle(b)}* · ${receiptDate(b.time)}`);
    if (!(r.cancelled && r.back!.length === 1)) for (const l of b.lines) out.push(`${l.measured ? `${l.qty} ` : `${l.qty}× `}${l.name}  ${money(-l.total)}`);
    if (b.offBook > 0) out.push(`${t('Taken off the credit')}: ${money(b.offBook)}`);
    if (b.kept > 0) out.push(`${t('Left with the shop')}: ${money(b.kept)}`);
    if (b.givenMobile) out.push(`${t('Given back')} · ${b.givenMobile.method}: ${money(b.givenMobile.amount)}`);
    if (b.given) out.push(`${t('Given back')} · ${b.method}: ${b.given}`);
  }
  if (r.cancelled && r.back!.length > 1) out.push('', `❌ *${t('Cancelled').toUpperCase()}*`);
  else if (!r.cancelled && r.left != null) {
    out.push('', `*${t('New total')}: ${money(r.left)}*`);
    if (r.bookChange > 0) out.push(`*${t('Demand')}: ${money(demandNow(r))}*`);
  }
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

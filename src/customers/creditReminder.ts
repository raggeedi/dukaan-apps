import { db, shopId } from '../db/database';
import { formatMoney } from '../lib/money';
import { methodInfo, payMethods } from '../lib/payments';
import { countryById, countryOfShop } from '../lib/countries';
import { formatDay, parseDbTime } from '../lib/dates';
import { itemLabelSql } from '../lib/units';
import { t, tWord } from '../i18n/i18n';
import { KEPT_MONEY, OLD_DEBT, paidParts, USED_CREDIT } from '../sales/saleMoney';
import { reasonShort } from '../sales/returnReasons';

// One line of a client's credit history, with what they bought when it was a sale.
export type HistoryEntry = {
  id: string;
  amount: number; // above 0 = they took on credit, below 0 = they paid
  paid_by: string | null;
  sale_id: string | null;
  created_at: string;
  items: string | null; // "2× Bread, 0.5 kg Maize" (only for sales)
  // Only for sales: the whole bill, what really came in then, and how.
  bill: number | null;
  paid_then: number | null;
  sale_paid_by: string | null;
  mobile_by: string | null; // paid by mobile money and cash together: the mobile part
  mobile_amount: number | null;
  // A sale cancelled, or items brought back (bill and paid_then are below zero):
  returns: string | null; // the sale it takes back
  return_all: number | null; // 1: nothing of that sale is left
  return_reason: string | null; // 'mistake', 'returned' or 'broken'
};

// The query for that history, newest first. Used by the client page too.
// A function, so the words follow the language and "plate" in a restaurant
// (made once when the app opened, a restaurant's history said "0.5 kg Rice").
export const historySql = () => `
  SELECT e.id, e.amount, e.paid_by, e.sale_id, e.created_at,
         s.total AS bill, s.total - COALESCE(s.book_change, 0) AS paid_then, s.paid_by AS sale_paid_by, s.mobile_by, s.mobile_amount,
         s.returns_sale_id AS returns, s.return_all, s.return_reason,
         (SELECT group_concat(${itemLabelSql()}, ', ')
          FROM sale_items i JOIN products p ON p.id = i.product_id
          WHERE i.sale_id = e.sale_id) AS items
  FROM credit_entries e
  LEFT JOIN sales s ON s.id = e.sale_id
  WHERE e.customer_id = ?
  -- julianday keeps the milliseconds: two entries in the same second stay in
  -- the order they were made, so "Left after this" reads right. A sale's own
  -- two entries: the client's money used up is the older one.
  ORDER BY julianday(e.created_at) DESC, (e.paid_by IN ('${USED_CREDIT}', '${KEPT_MONEY}')) ASC`;

// Puts the entries into days: [{ day: "Mon 14 Dec", entries: [...] }, ...], newest day first.
export function groupByDay(entries: HistoryEntry[]) {
  const days: { day: string; entries: HistoryEntry[] }[] = [];
  for (const e of entries) {
    const day = formatDay(parseDbTime(e.created_at));
    if (days.length === 0 || days[days.length - 1].day !== day) days.push({ day, entries: [] });
    days[days.length - 1].entries.push(e);
  }
  return days;
}

// What was left in the book after each entry: entries come newest first, so
// it is the sum of that entry and every older one. Same order as entries.
export function leftAfter(entries: HistoryEntry[]) {
  const left: number[] = new Array(entries.length);
  let sum = 0;
  for (let i = entries.length - 1; i >= 0; i--) {
    sum += entries[i].amount ?? 0;
    left[i] = sum;
  }
  return left;
}

// A sale bought on credit where the client paid part then: "Bill $36.90 ·
// you paid $20.00 cash · left $16.90". Empty when they paid nothing then.
export function partPaidText(e: HistoryEntry) {
  if (!e.sale_id || isUsedCredit(e) || e.amount <= 0 || e.bill == null || !e.paid_then || e.paid_then <= 0) return '';
  return t('Bill {bill} · you paid {paid} {method} · left {left}', {
    bill: formatMoney(e.bill),
    paid: formatMoney(e.paid_then),
    method: e.mobile_by ? `(${salePaidParts(e).map((p) => `${methodName(p.by)} ${formatMoney(p.amount)}`).join(' + ')})` : methodName(e.sale_paid_by),
    left: formatMoney(e.amount),
  });
}

// The ways the sale of this entry was paid, and how much by each.
export const salePaidParts = (e: HistoryEntry) => paidParts({ ...e, paid_by: e.sale_paid_by ?? 'cash' }, e.paid_then ?? 0);

// The client's own money (left with the shop before) used up on a sale.
// It brings the balance back up, but they owe nothing for it.
export const isUsedCredit = (e: HistoryEntry) => !!e.sale_id && e.paid_by === USED_CREDIT;

// Money of a cancelled sale that the client left with the shop.
export const isKeptMoney = (e: HistoryEntry) => !!e.sale_id && e.paid_by === KEPT_MONEY;

// A debt copied from the shop's paper book (below 0: it was written too high).
export const isOldDebt = (e: HistoryEntry) => !e.sale_id && e.paid_by === OLD_DEBT;

// Plain words for one entry, used on the page and in the message.
export function entryLabel(e: HistoryEntry) {
  if (isOldDebt(e)) return e.amount > 0 ? t('Old debt from the paper book') : t('Old debt corrected');
  if (!e.sale_id && e.amount > 0) return `${t('Given back')} · ${methodName(e.paid_by)}`;
  if (!e.sale_id) return `${t('Paid')} · ${methodName(e.paid_by)}`;
  if (isKeptMoney(e)) return t('Kept for next time');
  if (e.returns) return e.return_all ? t('Sale cancelled') : reasonShort(e.return_reason);
  if (isUsedCredit(e)) return t('Used the money they left');
  return e.amount > 0 ? t('Bought on credit') : t('Paid extra on a sale');
}

// "Cash", "Airtel Money": the payment method's name in the phone's language.
const methodName = (id: string | null) => tWord(methodInfo(id)?.label ?? '');

// "0759 220311" → "256759220311", the form wa.me needs. The calling code
// comes from the shop's country (old shops: guessed from the money). Also
// numbers written without the first 0 ("63 418 5520"), with 00 or +, or with
// both the code and the 0 ("+252 063..."). Empty when the number can't be
// completed: WhatsApp then asks who to send it to, and never picks a stranger
// in another country.
export function whatsAppNumber(phone: string, shop: { country?: string | null; currency?: string | null } | undefined) {
  const digits = phone.replace(/\D/g, '').replace(/^00/, '');
  if (digits.length < 6) return '';
  const code = countryById(countryOfShop(shop))?.phone;
  if (code && digits.startsWith(`${code}0`)) return code + digits.slice(code.length + 1);
  const abroad = /^\s*(\+|00)/.test(phone); // written with its own country code
  // Without a code, numbers in these countries have at most 10 digits.
  const local = !abroad && (digits.startsWith('0') || (digits.length <= 10 && !(code && digits.startsWith(code))));
  if (!local) return digits;
  return code ? code + digits.replace(/^0/, '') : '';
}

// The reminder message, day by day, with the balance at the end.
// Only the last 10 days with entries are listed, so the message stays short.
export function reminderText(shopName: string, clientName: string, balance: number, entries: HistoryEntry[]) {
  const days = groupByDay(entries);
  const lines = [t('Hello {name} 👋', { name: clientName }), t('This is *{shop}*. Here is your credit:', { shop: shopName })];
  for (const d of days.slice(0, 10)) {
    lines.push('', `*${d.day}*`);
    for (const e of d.entries) {
      const money = formatMoney(Math.abs(e.amount));
      const bought = e.items ? `${e.items} → ` : '';
      if (isOldDebt(e)) lines.push(e.amount > 0 ? t('old debt from our paper book {money}', { money }) : t('old debt corrected, {money} less to pay', { money }));
      else if (!e.sale_id && e.amount > 0) lines.push(t('We gave you back {money} ({method})', { money, method: methodName(e.paid_by) }));
      else if (!e.sale_id) lines.push(t('You paid {money} ({method})', { money, method: methodName(e.paid_by) }));
      else if (isKeptMoney(e)) lines.push(`↩️ ${bought}${t('we keep {money} for you', { money })}`);
      else if (e.returns && e.return_reason === 'mistake') lines.push(`↩️ ${bought}${t('written by mistake, {money} less to pay', { money })}`);
      else if (e.returns) lines.push(`↩️ ${bought}${t('brought back, {money} less to pay', { money })}`);
      else if (isUsedCredit(e)) lines.push(bought + t('paid with {money} you left with us', { money }));
      else if (e.amount > 0 && partPaidText(e)) lines.push(e.items ? `${e.items}\n${partPaidText(e)}` : partPaidText(e));
      else if (e.amount > 0) lines.push(bought + t('on credit {money}', { money }));
      else lines.push(bought + t('you paid {money} extra', { money }));
    }
  }
  if (days.length > 10) lines.push('', t('…and older entries'));
  lines.push('', `*${t('Balance: {money}', { money: formatMoney(balance) })}*`);
  // "You can pay with Cash, EVC Plus or eDahab": the ways this shop takes.
  const ways = payMethods().map((m) => tWord(m.label));
  const list = ways.length > 1 ? `${ways.slice(0, -1).join(', ')} ${t('or')} ${ways[ways.length - 1]}` : ways[0];
  lines.push(t('You can pay with {ways}. Thank you! 🙏', { ways: list }));
  return lines.join('\n');
}

// Opens WhatsApp on the client's chat with the reminder ready to send.
export async function sendCreditReminder(customerId: string) {
  // Open the new tab right away (inside the tap), or some phones block it.
  const tab = window.open('', '_blank');
  try {
    await openReminder(customerId, tab);
  } catch (error) {
    tab?.close(); // don't leave an empty tab behind
    throw error;
  }
}

async function openReminder(customerId: string, tab: Window | null) {
  const client = await db.get<{ name: string; phone: string }>('SELECT name, phone FROM customers WHERE id = ?', [
    customerId,
  ]);
  const shop = await db.getOptional<{ name: string; currency: string; country: string | null }>(
    'SELECT name, currency, country FROM shops ORDER BY id = ? DESC LIMIT 1',
    [shopId()],
  );
  const entries = await db.getAll<HistoryEntry>(historySql(), [customerId]);
  const balance = entries.reduce((sum, e) => sum + (e.amount ?? 0), 0);
  const text = reminderText(shop?.name ?? t('My Shop'), client.name, balance, entries);
  const url = `https://wa.me/${whatsAppNumber(client.phone, shop ?? undefined)}?text=${encodeURIComponent(text)}`;
  if (tab) tab.location.href = url;
  else window.location.href = url;
}

import { db, shopId } from '../db/database';
import { formatMoney } from '../lib/money';
import { PAYMENT_METHODS } from '../lib/payments';
import { formatDay, parseDbTime } from '../lib/dates';
import { ITEM_LABEL_SQL } from '../lib/units';

// One line of a client's credit history, with what they bought when it was a sale.
export type HistoryEntry = {
  id: string;
  amount: number; // above 0 = they took on credit, below 0 = they paid
  paid_by: string | null;
  sale_id: string | null;
  created_at: string;
  items: string | null; // "2× Bread, 0.5 kg Maize" (only for sales)
};

// The query for that history, newest first. Used by the client page too.
export const HISTORY_SQL = `
  SELECT e.id, e.amount, e.paid_by, e.sale_id, e.created_at,
         (SELECT group_concat(${ITEM_LABEL_SQL}, ', ')
          FROM sale_items i JOIN products p ON p.id = i.product_id
          WHERE i.sale_id = e.sale_id) AS items
  FROM credit_entries e
  WHERE e.customer_id = ?
  ORDER BY datetime(e.created_at) DESC`;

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

// Plain words for one entry, used on the page and in the message.
export function entryLabel(e: HistoryEntry) {
  const method = PAYMENT_METHODS.find((m) => m.id === e.paid_by)?.label ?? '';
  if (!e.sale_id) return `Paid · ${method}`;
  return e.amount > 0 ? 'Bought on credit' : 'Paid extra on a sale';
}

// The country code for WhatsApp, guessed from the shop's money.
const COUNTRY_CODE: Record<string, string> = { UGX: '256', KES: '254', TZS: '255', RWF: '250', BDT: '880' };

// "0759 220311" → "256759220311", the form wa.me needs.
export function whatsAppNumber(phone: string, currency: string) {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0')) return (COUNTRY_CODE[currency] ?? '256') + digits.slice(1);
  return digits;
}

// The reminder message, day by day, with the balance at the end.
// Only the last 10 days with entries are listed, so the message stays short.
export function reminderText(shopName: string, clientName: string, balance: number, entries: HistoryEntry[]) {
  const days = groupByDay(entries);
  const lines = [`Hello ${clientName} 👋`, `This is *${shopName}*. Here is your credit:`];
  for (const d of days.slice(0, 10)) {
    lines.push('', `*${d.day}*`);
    for (const e of d.entries) {
      const money = formatMoney(Math.abs(e.amount));
      if (!e.sale_id) lines.push(`You paid ${money} (${entryLabel(e).replace('Paid · ', '').toLowerCase()})`);
      else if (e.amount > 0) lines.push(`${e.items ? `${e.items} → ` : ''}on credit ${money}`);
      else lines.push(`${e.items ? `${e.items} → ` : ''}you paid ${money} extra`);
    }
  }
  if (days.length > 10) lines.push('', '…and older entries');
  lines.push('', `*Balance: ${formatMoney(balance)}*`);
  lines.push('You can pay in cash, MTN MoMo or Airtel Money. Thank you! 🙏');
  return lines.join('\n');
}

// Opens WhatsApp on the client's chat with the reminder ready to send.
export async function sendCreditReminder(customerId: string) {
  // Open the new tab right away (inside the tap), or some phones block it.
  const tab = window.open('', '_blank');
  const client = await db.get<{ name: string; phone: string }>('SELECT name, phone FROM customers WHERE id = ?', [
    customerId,
  ]);
  const shop = await db.getOptional<{ name: string; currency: string }>(
    'SELECT name, currency FROM shops ORDER BY id = ? DESC LIMIT 1',
    [shopId()],
  );
  const entries = await db.getAll<HistoryEntry>(HISTORY_SQL, [customerId]);
  const balance = entries.reduce((sum, e) => sum + (e.amount ?? 0), 0);
  const text = reminderText(shop?.name ?? 'My Shop', client.name, balance, entries);
  const url = `https://wa.me/${whatsAppNumber(client.phone, shop?.currency ?? 'UGX')}?text=${encodeURIComponent(text)}`;
  if (tab) tab.location.href = url;
  else window.location.href = url;
}

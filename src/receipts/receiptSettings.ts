import { db } from '../db/database';

// Receipts are optional. A new shop starts with WhatsApp receipts on, so Checkout
// offers them (see sync/account.ts); older shops kept what they had, off unless
// the owner switched them on. The owner changes it in More → Receipts. The settings live on the shop row (column
// `receipt`, JSON text) so every phone of the shop, cashiers too, gets them.
export type ReceiptSettings = {
  on: boolean; // give receipts at all
  printer: boolean; // the shop has a printer (off: only WhatsApp is offered)
  startOn: 'none' | 'print'; // what Checkout starts on (the cashier can change it)
  paper: 58 | 80; // receipt paper width in mm
  phone: string; // the shop's phone number, printed on the receipt
  footer: string; // words at the bottom, e.g. "Thank you! Come again"
};

export type ReceiptChoice = 'none' | 'print' | 'whatsapp';

export const RECEIPTS_OFF: ReceiptSettings = { on: false, printer: false, startOn: 'none', paper: 58, phone: '', footer: '' };

// What a new shop starts with: WhatsApp only, and each sale starts on "No receipt".
export const NEW_SHOP_RECEIPTS: ReceiptSettings = { ...RECEIPTS_OFF, on: true };

// The shop column → settings. Anything missing or broken falls back to "off".
export function readReceiptSettings(text: string | null | undefined): ReceiptSettings {
  if (!text) return RECEIPTS_OFF;
  let raw: Partial<ReceiptSettings>;
  try {
    raw = JSON.parse(text) as Partial<ReceiptSettings>;
  } catch {
    return RECEIPTS_OFF;
  }
  if (!raw || typeof raw !== 'object') return RECEIPTS_OFF;
  const printer = raw.printer === true;
  return {
    on: raw.on === true,
    printer,
    startOn: printer && raw.startOn === 'print' ? 'print' : 'none',
    paper: raw.paper === 80 ? 80 : 58,
    phone: typeof raw.phone === 'string' ? raw.phone.slice(0, 40) : '',
    footer: typeof raw.footer === 'string' ? raw.footer.slice(0, 120) : '',
  };
}

// Read once by App.tsx from the shop row, like the money settings.
let current: ReceiptSettings = RECEIPTS_OFF;
export function setReceiptSettings(s: ReceiptSettings) {
  current = s;
}
export const receiptSettings = () => current;

// The receipt choices Checkout shows: none when receipts are off; Print only
// for a shop with a printer.
export function receiptChoices(s: ReceiptSettings = current): ReceiptChoice[] {
  if (!s.on) return [];
  return s.printer ? ['none', 'print', 'whatsapp'] : ['none', 'whatsapp'];
}

// Saves More → Receipts (every shop row on the phone, like the shop name).
export async function saveReceiptSettings(s: ReceiptSettings) {
  current = s;
  await db.execute('UPDATE shops SET receipt = ?', [JSON.stringify(s)]);
}

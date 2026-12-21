import { bluetoothSupported } from './bluetoothPrinter';

// Which printer THIS phone or computer prints to. Kept on the device, not on
// the shop: the till computer may have a USB printer while a cashier's phone
// has a Bluetooth one.
//   'page'      the browser's print page: any printer the phone or computer
//               knows (a USB receipt printer on a computer), or save as PDF
//   'bluetooth' a small Bluetooth receipt printer, straight from the app
export type PrinterKind = 'page' | 'bluetooth';

const KEY = 'receiptPrinterKind';
export function printerKind(): PrinterKind {
  return localStorage.getItem(KEY) === 'bluetooth' && bluetoothSupported() ? 'bluetooth' : 'page';
}
export function setPrinterKind(kind: PrinterKind) {
  localStorage.setItem(KEY, kind);
}

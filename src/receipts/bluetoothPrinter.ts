// Printing to a small Bluetooth receipt printer, straight from the app.
//
// Uses Web Bluetooth, which Chrome has on Android phones and on computers
// (not iPhones, not Firefox). It reaches printers that speak Bluetooth Low
// Energy (BLE); most cheap 58 mm printers sold today do. A printer that only
// has old "classic" Bluetooth can't be reached from a web app: that shop uses
// the print page (Phone print / PDF) instead.

// Only the bits of Web Bluetooth we use (TypeScript doesn't ship them).
type Characteristic = {
  properties: { write: boolean; writeWithoutResponse: boolean };
  writeValueWithResponse?: (data: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (data: BufferSource) => Promise<void>;
  writeValue: (data: BufferSource) => Promise<void>;
};
type Service = { getCharacteristics: () => Promise<Characteristic[]> };
type Server = { connected: boolean; getPrimaryServices: () => Promise<Service[]> };
type Device = { id: string; name?: string; gatt?: { connected: boolean; connect: () => Promise<Server> } };
type Bluetooth = {
  requestDevice: (options: { acceptAllDevices: boolean; optionalServices: string[] }) => Promise<Device>;
  getDevices?: () => Promise<Device[]>;
};

const bluetooth = () => (navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth;
export const bluetoothSupported = () => typeof navigator !== 'undefined' && !!bluetooth();

// The ways printers offer to receive what to print. A web page may only talk
// to the ones it names when asking for the printer, so the usual ones of
// cheap receipt printers are all listed.
const PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb', // most 58 mm printers (MTP-II, PT-210, Goojprt ...)
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // many Chinese thermal printers
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Microchip "transparent UART" modules
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb', // cat-style mini printers
];

// The printer this phone uses, remembered for next time (its name for the
// More page, its id to find it again without asking).
const SAVED = 'receiptBluetoothPrinter';
export function savedPrinter(): { id: string; name: string } | null {
  try {
    return JSON.parse(localStorage.getItem(SAVED) ?? 'null');
  } catch {
    return null;
  }
}
export function forgetPrinter() {
  localStorage.removeItem(SAVED);
  device = null;
  target = null;
}

let device: Device | null = null;
let target: Characteristic | null = null;

export class NoPrinterError extends Error {
  constructor() {
    super('No Bluetooth printer is connected on this phone.');
  }
}
export class NotAPrinterError extends Error {
  constructor() {
    super('This Bluetooth device does not take print jobs.');
  }
}

// Shows Chrome's list of Bluetooth devices near the phone, and connects to
// the one picked. Must be called right from a tap (Chrome's rule).
export async function choosePrinter(): Promise<string> {
  const bt = bluetooth();
  if (!bt) throw new Error('This browser has no Bluetooth.');
  const picked = await bt.requestDevice({ acceptAllDevices: true, optionalServices: PRINTER_SERVICES });
  device = picked;
  target = null;
  await connect();
  const name = picked.name || 'Printer';
  localStorage.setItem(SAVED, JSON.stringify({ id: picked.id, name }));
  return name;
}

// Finds where to send the bytes: the first part of the printer that can be written to.
async function connect(): Promise<Characteristic> {
  if (target && device?.gatt?.connected) return target;
  if (!device?.gatt) throw new NoPrinterError();
  const server = await device.gatt.connect();
  let services: Service[] = [];
  try {
    services = await server.getPrimaryServices();
  } catch {
    throw new NotAPrinterError();
  }
  for (const service of services) {
    for (const c of await service.getCharacteristics()) {
      if (c.properties.write || c.properties.writeWithoutResponse) {
        target = c;
        return c;
      }
    }
  }
  throw new NotAPrinterError();
}

// After the app was closed, the printer is found again without asking, where
// Chrome allows it (getDevices). Otherwise the cashier taps Connect once.
async function findAgain(): Promise<boolean> {
  if (device) return true;
  const saved = savedPrinter();
  const bt = bluetooth();
  if (!saved || !bt?.getDevices) return false;
  try {
    const known = await bt.getDevices();
    device = known.find((d) => d.id === saved.id) ?? null;
  } catch {
    device = null;
  }
  return !!device;
}

// Is a printer ready to print without a tap first?
export const printerReady = () => !!device || (!!savedPrinter() && !!bluetooth()?.getDevices);

// Sends the receipt. Printers take small pieces at a time, so the bytes are
// sent in parts of 100.
export async function printBytes(bytes: Uint8Array) {
  if (!(await findAgain())) throw new NoPrinterError();
  const c = await connect();
  const fast = c.properties.writeWithoutResponse && c.writeValueWithoutResponse;
  for (let i = 0; i < bytes.length; i += 100) {
    const part = bytes.slice(i, i + 100);
    if (fast) {
      await c.writeValueWithoutResponse!(part);
      await new Promise((r) => setTimeout(r, 25)); // let the printer keep up
    } else if (c.writeValueWithResponse) {
      await c.writeValueWithResponse(part);
    } else {
      await c.writeValue(part);
    }
  }
}

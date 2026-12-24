import { describe, expect, it, vi } from 'vitest';

// receipt.ts reads sales from the phone's database; these tests only build
// receipts from ready data, so the database is left out.
vi.mock('../db/database', () => ({ db: {}, shopId: () => 'shop', currentStaffId: () => null }));

const { receiptRows, receiptMessage, inPaidMoney, receiptCode } = await import('./receipt');
const { escPos, plain, receiptLines, pairLine } = await import('./escpos');
const { readReceiptSettings, receiptChoices, RECEIPTS_OFF } = await import('./receiptSettings');
const { setCurrency } = await import('../lib/money');
type Receipt = import('./receipt').Receipt;

function sale(extra: Partial<Receipt> = {}): Receipt {
  return {
    code: '4F2A9C',
    shopName: 'Dukaanka Hodan',
    phone: '063 444 1234',
    footer: 'Mahadsanid! Soo noqo 🙏',
    time: new Date(2026, 11, 21, 14, 32),
    staff: 'Amina',
    customerName: null,
    customerPhone: null,
    lines: [
      { name: 'Bariis, 1 kiish 50 kg', qty: '1', measured: false, unitPrice: 2800, total: 2800 },
      { name: 'Sonkor', qty: '1½ kg', measured: true, unitPrice: 120, total: 180 },
    ],
    total: 2980,
    method: 'Cash',
    paidCurrency: null,
    paidAmount: null,
    cashGiven: 3000,
    change: 20,
    bookChange: 0,
    ...extra,
  };
}

describe('receipt settings', () => {
  it('are off for every shop until switched on', () => {
    expect(readReceiptSettings(null)).toEqual(RECEIPTS_OFF);
    expect(readReceiptSettings('not json')).toEqual(RECEIPTS_OFF);
    expect(receiptChoices(RECEIPTS_OFF)).toEqual([]);
  });

  it('offer Print only to a shop with a printer', () => {
    const noPrinter = readReceiptSettings('{"on":true,"printer":false,"startOn":"print"}');
    expect(receiptChoices(noPrinter)).toEqual(['none', 'whatsapp']);
    expect(noPrinter.startOn).toBe('none'); // can't start on Print without a printer
    const printer = readReceiptSettings('{"on":true,"printer":true,"startOn":"print","paper":80}');
    expect(receiptChoices(printer)).toEqual(['none', 'print', 'whatsapp']);
    expect(printer.startOn).toBe('print');
    expect(printer.paper).toBe(80);
  });
});

describe('receipt', () => {
  setCurrency('USD');

  it('says when a sale was cancelled, or what was brought back and the new total', () => {
    const back = { time: new Date(2026, 11, 21, 15, 10), lines: [{ name: 'Sonkor', qty: '1½ kg', measured: true, total: 180 }], given: '$1.80', method: 'Cash', offBook: 0, kept: 0 };
    const some = receiptLines(receiptRows(sale({ back: [back], cancelled: null, left: 2800 })), 58);
    expect(some.join('\n')).toMatch(/BROUGHT BACK +21\/12\/26 15:10\n  1 1\/2 kg Sonkor +-1\.80\nGiven back - Cash +\$1\.80\n-+\nNEW TOTAL +\$28\.00/);
    for (const l of some) expect(l.length).toBeLessThanOrEqual(32);
    const wrong = sale({ back: [{ ...back, mistake: true }], cancelled: null, left: 2800 });
    expect(receiptLines(receiptRows(wrong), 58).join('\n')).toMatch(/WRONG SALE +21\/12\/26 15:10/);
    expect(receiptMessage(wrong)).toContain('*Wrong sale*');
    const all = { ...back, given: '$29.80' };
    const whole = receiptLines(receiptRows(sale({ back: [all], cancelled: all.time, left: 0 })), 58).join('\n');
    expect(whole).toContain('CANCELLED');
    expect(whole).not.toMatch(/NEW TOTAL|BROUGHT BACK/);
    expect(receiptMessage(sale({ back: [all], cancelled: all.time, left: 0 }))).toContain('❌ *CANCELLED*');
  });

  it('fits 58 mm paper: no line longer than 32 letters, only plain letters', () => {
    const lines = receiptLines(receiptRows(sale()), 58);
    for (const l of lines) {
      expect(l.length).toBeLessThanOrEqual(32);
      expect(l).toMatch(/^[\x20-\x7e]*$/);
    }
    expect(lines.join('\n')).toContain('  1 1/2 kg x 1.20           1.80');
    expect(lines.find((l) => l.startsWith('BILL'))).toBe('BILL' + ' '.repeat(22) + '$29.80');
    expect(lines.find((l) => l.startsWith('Change given'))).toBe('Change given' + ' '.repeat(15) + '$0.20');
    expect(lines.at(-1)).toBe('      Mahadsanid! Soo noqo');
  });

  it('uses 48 letters on 80 mm paper', () => {
    const lines = receiptLines(receiptRows(sale()), 80);
    expect(Math.max(...lines.map((l) => l.length))).toBe(48);
  });

  it('shows money paid in other money, with the change in that money', () => {
    const rows = receiptRows(sale({ paidCurrency: 'SLSH', paidAmount: 260000, cashGiven: 260000, change: 6700 }));
    const lines = receiptLines(rows, 58);
    expect(lines).toContain('Paid - Cash        Sh.SL 260,000');
    expect(lines).toContain('Change given         Sh.SL 6,700');
  });

  it('shows the bill, what was paid and what is demanded', () => {
    const lines = receiptLines(receiptRows(sale({ customerName: 'Asha', cashGiven: 2000, change: 0, bookChange: 980 })), 58);
    expect(lines).toContain('Client: Asha');
    expect(lines).toContain('BILL' + ' '.repeat(22) + '$29.80');
    expect(lines).toContain('Paid - Cash' + ' '.repeat(15) + '$20.00');
    expect(lines).toContain('DEMAND' + ' '.repeat(21) + '$9.80');
  });

  it('all on credit, all by phone, and items brought back from a sale on credit', () => {
    const none = receiptMessage(sale({ customerName: 'Asha', cashGiven: 0, change: 0, bookChange: 2980 }));
    expect(none).toContain('*Bill: $29.80*\nPaid: $0.00\n*Demand: $29.80*');
    const phone = receiptMessage(sale({ method: 'Zaad', cashGiven: null, change: 0 }));
    expect(phone).toContain('*Bill: $29.80*\nPaid: $29.80 · Zaad');
    expect(phone).not.toContain('Demand');
    const back = { time: new Date(2026, 11, 21, 15, 10), lines: [], given: '', method: 'Cash', offBook: 180, kept: 0 };
    const less = receiptMessage(sale({ customerName: 'Asha', cashGiven: 2000, change: 0, bookChange: 980, back: [back], left: 2800 }));
    expect(less).toContain('*New total: $28.00*\n*Demand: $8.00*');
  });

  it('shows a part paid by phone money and what is left to pay', () => {
    const lines = receiptLines(receiptRows(sale({ method: 'Zaad', cashGiven: 1000, change: 0, bookChange: 1980, customerName: 'Asha' })), 58);
    expect(lines).toContain('Paid - Zaad' + ' '.repeat(15) + '$10.00');
    expect(lines).toContain('DEMAND' + ' '.repeat(20) + '$19.80');
  });

  it("shows the client's own money used, and does not demand it", () => {
    const r = sale({ customerName: 'Asha', cashGiven: 980, change: 0, bookChange: 0, creditUsed: 2000 });
    const lines = receiptLines(receiptRows(r), 58);
    expect(lines.some((l) => l.startsWith('Your money with the shop') && l.endsWith('-$20.00'))).toBe(true);
    expect(lines.some((l) => l.startsWith('DEMAND'))).toBe(false);
    expect(receiptMessage(r)).toContain('Your money with the shop: -$20.00');
  });

  it('writes a WhatsApp message', () => {
    const text = receiptMessage(sale());
    expect(text).toContain('*Dukaanka Hodan* 🧾');
    expect(text).toContain('1× Bariis, 1 kiish 50 kg  $28.00');
    expect(text).toContain('1½ kg Sonkor  $1.80');
    expect(text).toContain('*Bill: $29.80*');
    expect(text).toContain('Paid: $30.00 · Cash\nChange given: $0.20');
  });

  it('a restaurant receipt names the table and the waiter', () => {
    const r = sale({ restaurant: true, table: 'Table 4', staff: 'Cabdi' });
    const lines = receiptLines(receiptRows(r), 58);
    expect(lines).toContain('Table 4 - Waiter: Cabdi');
    expect(lines.some((l) => l.startsWith('Cashier'))).toBe(false);
    expect(receiptMessage(r)).toContain('Table 4 · Waiter: Cabdi');
    // Paid straight away, with no table: only the waiter.
    expect(receiptLines(receiptRows(sale({ restaurant: true })), 58)).toContain('Waiter: Amina');
  });

  it('a bill says what to pay and that it is not paid, and never how it was paid', () => {
    const r = sale({ bill: true, restaurant: true, code: '', table: 'Table 4', cashGiven: null, change: 0, method: '' });
    const lines = receiptLines(receiptRows(r), 58);
    expect(lines).toContain('Table 4           21/12/26 14:32');
    expect(lines).toContain('TO PAY' + ' '.repeat(20) + '$29.80');
    expect(lines.at(-1)?.trim()).toBe('NOT PAID YET');
    expect(lines.join('\n')).not.toMatch(/Paid|BILL|Receipt/);
    const text = receiptMessage(r);
    expect(text).toContain('*To pay: $29.80*\nNOT PAID YET');
    expect(text).not.toMatch(/Paid|Receipt/);
  });

  it('turns change into the money it was paid in', () => {
    // $1 = 8,500 Sh.SL: 79 cents of change is 6,715 Sh.SL.
    expect(inPaidMoney(79, 'USD', 'SLSH', 8500)).toBe(6715);
    expect(receiptCode('4f2a9c11-2222-3333-4444-555566667777')).toBe('4F2A9C');
  });
});

describe('printer bytes', () => {
  it('only sends letters a receipt printer has', () => {
    expect(plain('Bariis 1½ kg × 2 🙏')).toBe('Bariis 1 1/2 kg x 2');
    expect(plain('Rasiid la’aan · Café')).toBe("Rasiid la'aan - Cafe");
  });

  it('starts fresh, and ends by feeding and cutting the paper', () => {
    const bytes = escPos(receiptRows(sale()), 58);
    expect([...bytes.slice(0, 2)]).toEqual([0x1b, 0x40]);
    expect([...bytes.slice(-6)]).toEqual([0x1b, 0x64, 4, 0x1d, 0x56, 1]);
    expect([...bytes].every((b) => b < 0x80)).toBe(true);
  });

  it('puts a long name on its own line with the amount below', () => {
    expect(pairLine('A very long product name that does not fit', '$1.00', 32)).toEqual([
      'A very long product name that',
      'does not fit',
      '                           $1.00',
    ]);
  });
});

describe('receipt of a bill paid by mobile money and cash', () => {
  const both = () => sale({ total: 1000, method: 'Cash', mobile: { method: 'Zaad', amount: 700 }, paidCurrency: 'SLSH', paidAmount: 30000, cashGiven: 30000, change: 4500 });

  it('has a Paid line for each', () => {
    const rows = receiptRows(both()).filter((r) => r.kind === 'pair').map((r) => `${r.left}: ${r.right}`);
    expect(rows).toEqual(expect.arrayContaining(['BILL: $10.00', 'Paid - Zaad: $7.00', 'Paid - Cash: Sh.SL 30,000', 'Change given: Sh.SL 4,500']));
    expect(receiptMessage(both())).toContain('Paid: $7.00 · Zaad\nPaid: Sh.SL 30,000 · Cash\nChange given: Sh.SL 4,500');
  });

  it('says what was given back each way', () => {
    const back = { time: new Date(2026, 11, 21, 15, 10), lines: [], given: '$3.00', method: 'Cash', givenMobile: { method: 'Zaad', amount: 700 }, offBook: 0, kept: 0 };
    expect(receiptMessage({ ...both(), back: [back], cancelled: back.time, left: 0 })).toContain('Given back · Zaad: $7.00\nGiven back · Cash: $3.00');
  });
});

import { describe, expect, it } from 'vitest';
import { convert, formatMoney, formatShort, fromMinor, setCurrency, toMinor, typedMoney } from './money';

describe('money', () => {
  it('shows shillings without cents and dollars with cents', () => {
    expect(formatMoney(5500, 'UGX')).toBe('UGX 5,500');
    expect(formatMoney(650, 'USD')).toBe('$6.50');
    expect(formatMoney(-650, 'USD')).toBe('-$6.50');
    expect(formatMoney(12000, 'SLSH')).toBe('Sh.SL 12,000');
  });

  it('takes no more digits when an amount is too big for the online database', () => {
    expect(typedMoney('5000000000', 'UGX')).toBe('500000000');
    expect(typedMoney('999999999', 'UGX')).toBe('999999999');
    expect(typedMoney('50000000.25', 'USD')).toBe('5000000');
    expect(typedMoney('19999999.99', 'USD')).toBe('19999999.99');
  });

  it('turns typed text into saved whole numbers and back', () => {
    expect(toMinor('6.50', 'USD')).toBe(650);
    expect(toMinor('1,250', 'UGX')).toBe(1250);
    expect(toMinor('0.1', 'USD') + toMinor('0.2', 'USD')).toBe(30); // no 0.30000000000000004
    expect(toMinor('abc', 'USD')).toBe(0);
    expect(fromMinor(650, 'USD')).toBe('6.50');
    expect(fromMinor(5500, 'UGX')).toBe('5500');
    expect(fromMinor(null, 'UGX')).toBe('');
  });

  it('changes money at the rate "how many for $1"', () => {
    const rates = { SLSH: 8500, UGX: 3700 };
    expect(convert(165, 'USD', 'SLSH', rates)).toBe(14025); // $1.65 = 14,025 Sh.SL
    expect(convert(20000, 'SLSH', 'USD', rates)).toBe(235); // 20,000 Sh.SL = $2.35
    expect(convert(5500, 'UGX', 'USD', rates)).toBe(149); // 5,500 UGX = $1.49
    expect(convert(100, 'USD', 'SOS', rates)).toBe(0); // no rate: 0, never a wrong number
  });

  it('shows the full amount in the small boxes, and shortens only from 100 million', () => {
    setCurrency('UGX');
    expect(formatShort(13500)).toBe('UGX 13,500');
    expect(formatShort(-13500)).toBe('-UGX 13,500');
    expect(formatShort(99999999)).toBe('UGX 99,999,999');
    expect(formatShort(135240000)).toBe('UGX 135.24M');
    expect(formatShort(1250000000)).toBe('UGX 1,250M');
    setCurrency('USD');
    expect(formatShort(650)).toBe('$6.50');
    expect(formatShort(18650)).toBe('$186.50');
  });

  it('keeps what is typed in a money box a number', () => {
    expect(typedMoney('2..50', 'USD')).toBe('2.50');
    expect(typedMoney('1.2.5', 'USD')).toBe('1.25');
    expect(typedMoney('2.', 'USD')).toBe('2.');
    expect(typedMoney('5.500', 'UGX')).toBe('5500');
    expect(typedMoney('5,500', 'UGX')).toBe('5500');
    expect(typedMoney('٥٬٥٠٠', 'UGX')).toBe('5500');
  });

  it('reads a comma as the dot of some phones, or as thousands', () => {
    const read = (text: string) => toMinor(typedMoney(text, 'USD'), 'USD');
    expect(read('6,50')).toBe(650);
    expect(read('6,5')).toBe(650);
    expect(read('6,')).toBe(600);
    expect(read('1,250')).toBe(125000);
    expect(read('1,250.75')).toBe(125075);
    expect(read('1,250,000')).toBe(125000000);
    expect(read('٦٫٥٠')).toBe(650);
    expect(toMinor('6,50', 'UGX')).toBe(650);
  });
});

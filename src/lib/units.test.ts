import { describe, expect, it } from 'vitest';
import { lineTotal, measureNice, measureText, moreThan, qtyForMoney, qtyNice, roundQty, stockText } from './units';

describe('weights and lengths', () => {
  it('keeps 4 decimals for stock, like the online database', () => {
    expect(roundQty(0.1 + 0.2)).toBe(0.3);
    expect(roundQty(1 / 3)).toBe(0.3333);
  });

  it('a hair more or less than nothing is nothing', () => {
    expect(measureText(-0.00001)).toBe('0 kg');
    // The last third of a kilo: stock has 0.3333, the sale 0.33333333.
    expect(moreThan(1 / 3, 0.333)).toBe(false);
    expect(moreThan(0.34, 0.333)).toBe(true);
  });

  it('money typed for a weight gives back the same money', () => {
    // "1,000 of maize" at 3,000 a kg
    const qty = qtyForMoney(1000, 3000);
    expect(qty).toBe(0.33333333);
    // Dear plates too: 10,000 of 30,000, and 50,000 of 1,300,000.
    expect(lineTotal(qtyForMoney(10_000, 30_000), 30_000)).toBe(10_000);
    expect(lineTotal(qtyForMoney(50_000, 1_300_000), 1_300_000)).toBe(50_000);
    expect(lineTotal(qty, 3000)).toBe(1000);
    // $1.00 of rice at $4.80 a kg (480 cents)
    expect(lineTotal(qtyForMoney(100, 480), 480)).toBe(100);
    expect(qtyForMoney(1000, 0)).toBe(0); // no price: nothing, not Infinity
  });

  it('writes amounts the easy way', () => {
    expect(measureNice(0.5, 'kg')).toBe('½ kg');
    expect(measureNice(2.25, 'kg')).toBe('2¼ kg');
    expect(stockText(24.5, 'kg')).toBe('24.5 kg');
    expect(stockText(12, 'piece')).toBe('12');
    expect(qtyNice(3, 'piece')).toBe('3');
    expect(qtyNice(0.5, 'piece')).toBe('0.5'); // sold by the kilo then, by the piece now
  });
});

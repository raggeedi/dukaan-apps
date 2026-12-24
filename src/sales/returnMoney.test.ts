import { describe, expect, it } from 'vitest';
import { backTotal, returnId, returnMoney, type ReturnMoneyInput, splitBack } from './returnMoney';

const back = (r: Partial<ReturnMoneyInput>) =>
  returnMoney({ value: 0, total: 0, owed: 0, usedOwn: 0, balance: 0, before: { value: 0, offBook: 0 }, keep: false, ...r });

describe('money when a sale is taken back', () => {
  it('a walk-in gets everything back', () => {
    expect(back({ value: 27000, total: 27000 })).toMatchObject({ offBook: 0, giveBack: 27000, kept: 0 });
  });

  it('what the client owes comes off first, the rest is given back', () => {
    expect(back({ value: 9000, total: 14500, owed: 4500, balance: 4500 })).toMatchObject({ offBook: 4500, giveBack: 4500, kept: 0 });
  });

  it('all on credit: no money moves', () => {
    expect(back({ value: 5500, total: 5500, owed: 5500, balance: 8000 })).toMatchObject({ offBook: 5500, giveBack: 0, kept: 0 });
  });

  it('credit already paid back since is given back as money', () => {
    expect(back({ value: 5500, total: 5500, owed: 5500, balance: 0 })).toMatchObject({ offBook: 0, giveBack: 5500 });
    expect(back({ value: 5500, total: 5500, owed: 5500, balance: 1500 })).toMatchObject({ offBook: 1500, giveBack: 4000 });
  });

  it('the client’s own money used on the sale goes back in the book', () => {
    expect(back({ value: 5500, total: 5500, usedOwn: 4800 })).toMatchObject({ offBook: 0, giveBack: 700, kept: 4800 });
  });

  it('kept for next time: nothing is handed over', () => {
    expect(back({ value: 9000, total: 14500, owed: 4500, balance: 4500, keep: true })).toMatchObject({ offBook: 4500, giveBack: 0, kept: 4500, canKeep: 4500 });
  });

  it('in two parts it comes to the same as at once', () => {
    const sale = { total: 14500, owed: 4500, usedOwn: 3000 };
    const first = back({ ...sale, value: 5500, balance: 4500 });
    const second = back({ ...sale, value: 9000, balance: 0, before: { value: 5500, offBook: first.offBook } });
    const whole = back({ ...sale, value: 14500, balance: 4500 });
    for (const k of ['offBook', 'giveBack', 'kept'] as const) expect(first[k] + second[k], k).toBe(whole[k]);
    expect(whole).toMatchObject({ offBook: 4500, giveBack: 7000, kept: 3000 });
  });
});

it('a line brought back in parts adds up to what was paid', () => {
  const price = 4855; // ⅓ kg steps don't divide evenly
  const parts = backTotal(1, 0.333, price) + backTotal(0.667, 0.333, price) + backTotal(0.334, 0.334, price);
  expect(parts).toBe(4855);
});

it('two phones make the same id, the second time another one', () => {
  const sale = '4f2a9c11-1b2c-4d3e-8f90-aabbccddffff';
  expect(returnId(sale, 0)).toBe('4f2a9c11-1b2c-8d3e-8f90-aabbccddffff');
  expect(returnId(sale, 1)).toBe('4f2a9c11-1b2c-8d3e-8f90-aabbccdd0000');
});

describe('giving back a sale paid by mobile money and cash', () => {
  it('the whole sale: each part the way it came', () => {
    expect(splitBack(14500, 4500, 10000)).toEqual({ mobile: 10000, cash: 4500 });
  });
  it('some items: cash first, the rest by phone', () => {
    expect(splitBack(3000, 4500, 10000)).toEqual({ mobile: 0, cash: 3000 });
    expect(splitBack(9000, 4500, 10000)).toEqual({ mobile: 4500, cash: 4500 });
  });
  it('never more by phone than came that way: credit paid back since goes in cash', () => {
    expect(splitBack(14500, 4000, 8000)).toEqual({ mobile: 8000, cash: 6500 });
    expect(splitBack(5000, -2000, 8000)).toEqual({ mobile: 5000, cash: 0 });
  });
});

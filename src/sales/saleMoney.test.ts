import { describe, expect, it } from 'vitest';
import { USED_CREDIT, bookEntries, saleMoney, paidParts } from './saleMoney';

const walkIn = { customerId: null, clientCredit: 0, keepExtra: true };
const client = { customerId: 'c1', clientCredit: 0, keepExtra: true };

describe('the money of a sale', () => {
  it('walk-in paying cash gets change', () => {
    expect(saleMoney({ ...walkIn, total: 5500, paidBy: 'cash', cashGiven: 10000 })).toEqual({ change: 4500, kept: 5500, bookChange: 0 });
  });

  it('walk-in paying by phone: no change, no book', () => {
    expect(saleMoney({ ...walkIn, total: 5500, paidBy: 'momo', cashGiven: null })).toEqual({ change: 0, kept: 5500, bookChange: 0 });
  });

  it('client paying less: you demand the rest', () => {
    expect(saleMoney({ ...client, total: 5500, paidBy: 'cash', cashGiven: 2000 })).toEqual({ change: 0, kept: 2000, bookChange: 3500 });
  });

  it('client paying more and keeping it in the book: they demand it', () => {
    expect(saleMoney({ ...client, total: 2000, paidBy: 'cash', cashGiven: 5000 })).toEqual({ change: 0, kept: 5000, bookChange: -3000 });
  });

  it('client paying more and taking change: the book does not move', () => {
    expect(saleMoney({ ...client, keepExtra: false, total: 2000, paidBy: 'cash', cashGiven: 5000 })).toEqual({ change: 3000, kept: 2000, bookChange: 0 });
  });

  it('client paying only part by phone: you demand the rest', () => {
    // Bill 5,500, only 2,000 came by Zaad.
    expect(saleMoney({ ...client, total: 5500, paidBy: 'zaad', cashGiven: 2000 })).toEqual({ change: 0, kept: 2000, bookChange: 3500 });
  });

  it('money the shop held for the client is used up first', () => {
    // The client had 1,000 with the shop; buys 500, pays nothing now.
    expect(saleMoney({ ...client, clientCredit: 500, total: 500, paidBy: 'cash', cashGiven: 0 })).toEqual({ change: 0, kept: 0, bookChange: 500 });
    // Buys 3,000 with 1,000 held, pays the 2,000 left by phone.
    expect(saleMoney({ ...client, clientCredit: 1000, total: 3000, paidBy: 'evc', cashGiven: null })).toEqual({ change: 0, kept: 2000, bookChange: 1000 });
  });
});

describe('the book entries of a sale', () => {
  it('nothing in the book: no entries', () => {
    expect(bookEntries(0, 0)).toEqual([]);
  });

  it('a client owes the rest: one entry', () => {
    expect(bookEntries(3500, 0)).toEqual([{ amount: 3500, paidBy: null }]);
  });

  it("the client's own money used up is its own marked entry, not new credit", () => {
    // Had 4,800 with the shop, bought 5,500, paid the 700 left.
    const money = saleMoney({ ...client, total: 5500, paidBy: 'cash', cashGiven: 700, clientCredit: 4800 });
    expect(money.bookChange).toBe(4800);
    expect(bookEntries(money.bookChange, 4800)).toEqual([{ amount: 4800, paidBy: USED_CREDIT }]);
  });

  it('own money used, and the client still owes part', () => {
    // Had 1,000, bought 5,500, paid 2,000: owes 2,500.
    const money = saleMoney({ ...client, total: 5500, paidBy: 'cash', cashGiven: 2000, clientCredit: 1000 });
    expect(bookEntries(money.bookChange, 1000)).toEqual([
      { amount: 1000, paidBy: USED_CREDIT },
      { amount: 2500, paidBy: null },
    ]);
  });

  it('own money used, and the client leaves extra again', () => {
    // Had 2,000, bought 5,000, paid 4,000 and kept the extra 1,000 in the book.
    const money = saleMoney({ ...client, total: 5000, paidBy: 'cash', cashGiven: 4000, clientCredit: 2000 });
    expect(bookEntries(money.bookChange, 2000)).toEqual([
      { amount: 2000, paidBy: USED_CREDIT },
      { amount: -1000, paidBy: null },
    ]);
  });
});

describe('mobile money and cash together', () => {
  const split = { clientCredit: 0, keepExtra: true, total: 14500, paidBy: 'cash' };

  it('gives the change of the cash, on top of what came by phone', () => {
    expect(saleMoney({ ...split, customerId: null, mobileAmount: 10000, cashGiven: 5000 })).toEqual({ change: 500, kept: 14500, bookChange: 0 });
  });

  it('puts what neither part covers in the client’s book', () => {
    expect(saleMoney({ ...split, customerId: 'sarah', mobileAmount: 8000, cashGiven: 4000 })).toEqual({ change: 0, kept: 12000, bookChange: 2500 });
  });

  it('uses the client’s own money first', () => {
    expect(saleMoney({ ...split, customerId: 'sarah', clientCredit: 1500, mobileAmount: 8000, cashGiven: 5000 })).toEqual({ change: 0, kept: 13000, bookChange: 1500 });
  });

  it('says how much came each way, mobile money first', () => {
    expect(paidParts({ paid_by: 'cash', mobile_by: 'momo', mobile_amount: 8000 }, 12000)).toEqual([{ by: 'momo', amount: 8000 }, { by: 'cash', amount: 4000 }]);
    expect(paidParts({ paid_by: 'zaad', mobile_by: null, mobile_amount: null }, 500)).toEqual([{ by: 'zaad', amount: 500 }]);
  });
});

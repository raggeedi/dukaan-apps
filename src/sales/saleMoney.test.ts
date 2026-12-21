import { describe, expect, it } from 'vitest';
import { saleMoney } from './saleMoney';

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

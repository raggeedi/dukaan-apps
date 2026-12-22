import { describe, expect, it, vi } from 'vitest';

// costTypes saves to the phone's database; these tests only use the plain
// helpers, so the database is left out.
vi.mock('../db/database', () => ({ db: {}, shopId: () => 'shop' }));
const { READY_MADE, costTypesText, daysIn, isSpread, monthlyShare, monthlyTotal, readCostTypes, typeIdOf } = await import('./costTypes');

describe('cost types', () => {
  it('starts with the ready-made types', () => {
    expect(readCostTypes(null).map((ty) => ty.id)).toEqual(READY_MADE.map((ty) => ty.id));
    expect(readCostTypes('not json')).toHaveLength(READY_MADE.length);
  });

  it("keeps the owner's changes and own types, and saves only those", () => {
    const types = readCostTypes(null).map((ty) => (ty.id === 'rent' ? { ...ty, price: 900000, seller: 'Maxamed' } : ty));
    types.push({ ...types[0], id: 'own-1', name: 'Camel meat', emoji: '🐪', unit: 'kg', price: 12000, builtin: false });
    const text = costTypesText(types);
    const saved = JSON.parse(text);
    expect(saved.map((x: { id: string }) => x.id)).toEqual(['rent', 'own-1']);
    expect(saved[0].name).toBeUndefined(); // a ready-made name stays the translated one
    const back = readCostTypes(text);
    expect(back.find((ty) => ty.id === 'rent')?.price).toBe(900000);
    expect(back.find((ty) => ty.id === 'own-1')).toMatchObject({ name: 'Camel meat', unit: 'kg', builtin: false });
  });

  it('guesses the type of a cost written before types existed', () => {
    expect(typeIdOf(null, 'Gas / charcoal')).toBe('charcoal');
    expect(typeIdOf(null, 'Market (meat, rice, vegetables)')).toBe('market');
    expect(typeIdOf(null, 'Staff pay')).toBe('staff');
    expect(typeIdOf(null, 'Kirada')).toBe('rent');
    expect(typeIdOf(null, 'tyres')).toBe('other');
    expect(typeIdOf('own-1', 'Gas')).toBe('own-1');
  });
});

describe('monthly costs', () => {
  const types = readCostTypes(JSON.stringify([{ id: 'rent', price: 900000 }, { id: 'staff', price: 600000 }, { id: 'power', price: 30000, hidden: true }]));

  it('spreads only monthly types with an amount, not hidden ones', () => {
    expect(isSpread(types.find((ty) => ty.id === 'rent'))).toBe(true);
    expect(isSpread(types.find((ty) => ty.id === 'power'))).toBe(false);
    expect(isSpread(types.find((ty) => ty.id === 'charcoal'))).toBe(false);
    expect(monthlyTotal(types)).toBe(1500000);
  });

  it('gives each day 1/30 of a month', () => {
    expect(monthlyShare(types, 1)).toBe(50000);
    expect(monthlyShare(types, 7)).toBe(350000);
  });

  it('counts the days of a report period', () => {
    const now = new Date(2026, 11, 22, 15, 0);
    const midnight = (daysBack: number) => {
      const d = new Date(2026, 11, 22 - daysBack);
      return d.toISOString().slice(0, 19).replace('T', ' ');
    };
    const longAgo = midnight(200);
    expect(daysIn(midnight(0), '9999-12-31', longAgo, now)).toBe(1);
    expect(daysIn(midnight(6), '9999-12-31', longAgo, now)).toBe(7);
    expect(daysIn(midnight(3), midnight(2), longAgo, now)).toBe(1); // a day picked on the calendar
    // A restaurant that started 2 days ago at noon: 3 days of rent, not 30.
    const started = new Date(2026, 11, 20, 12, 0).toISOString().slice(0, 19).replace('T', ' ');
    expect(daysIn(midnight(29), '9999-12-31', started, now)).toBe(3);
    expect(daysIn(midnight(5), midnight(4), started, now)).toBe(0); // a day before it started
    expect(daysIn(midnight(29), '9999-12-31', null, now)).toBe(0); // nothing written yet
  });
});

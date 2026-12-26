import { describe, expect, it, vi } from 'vitest';

// costTypes saves to the phone's database; these tests only use the plain
// helpers, so the database is left out.
vi.mock('../db/database', () => ({ db: {}, shopId: () => 'shop' }));
const { READY_MADE, costTypesText, daysBetween, findType, monthlyShare, offeredTypes, readCostTypes, typeIdOf, typeNamed } = await import('./costTypes');

const dbTime = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');
const name = (ty: { name: string }) => ty.name;

describe('cost types', () => {
  it('starts with the ready-made daily and monthly types', () => {
    const types = readCostTypes(null);
    expect(types.map((ty) => ty.id)).toEqual(READY_MADE.map((ty) => ty.id));
    expect(types.filter((ty) => ty.monthly).map((ty) => ty.id)).toEqual(['rent', 'staff', 'power']);
    expect(types.find((ty) => ty.id === 'other')?.hidden).toBe(true); // "＋ Other" asks for a name now
    expect(readCostTypes('not json')).toHaveLength(READY_MADE.length);
  });

  // (Chicken, fish and milk have a buying price instead.)
  it('offers a meat shop its animals, and a restaurant its own costs', () => {
    const ids = (meat: boolean) => offeredTypes(readCostTypes(null), meat).map((ty) => ty.id);
    expect(ids(true)).toEqual(['goat', 'beef', 'camel', 'transport', 'rent', 'staff', 'power', 'other']);
    expect(ids(false)).toEqual(['market', 'charcoal', 'water', 'transport', 'rent', 'staff', 'power', 'other']);
  });

  it("keeps the owner's own names, and saves only those and changed ready-made ones", () => {
    const types = readCostTypes(null).map((ty) => (ty.id === 'rent' ? { ...ty, price: 900000 } : ty));
    types.push({ id: 'own-1', name: 'Guard', emoji: '🧾', monthly: true, price: null, hidden: false, builtin: false });
    const text = costTypesText(types);
    const saved = JSON.parse(text);
    expect(saved.map((x: { id: string }) => x.id)).toEqual(['rent', 'own-1']);
    expect(saved[0].name).toBeUndefined(); // a ready-made name stays the translated one
    const back = readCostTypes(text);
    expect(back.find((ty) => ty.id === 'rent')?.price).toBe(900000);
    expect(back.find((ty) => ty.id === 'own-1')).toMatchObject({ name: 'Guard', monthly: true, builtin: false });
  });

  it('reads settings an older version saved, and ignores what is gone', () => {
    const old = JSON.stringify([
      { id: 'market', food: true, unit: 'kg', seller: 'Xaliimo' },
      { id: 'own-2', name: 'Camel meat', emoji: '🐪', monthly: false, unit: 'kg', price: 12000, food: true },
    ]);
    const types = readCostTypes(old);
    expect(types.find((ty) => ty.id === 'own-2')).toEqual({
      id: 'own-2', name: 'Camel meat', emoji: '🐪', monthly: false, price: 12000, hidden: false, builtin: false,
    });
    expect(JSON.parse(costTypesText(types)).map((x: { id: string }) => x.id)).toEqual(['own-2']);
  });

  it('uses the same type again when a name typed with Other is there already', () => {
    const types = readCostTypes(JSON.stringify([{ id: 'own-1', name: 'Guard', monthly: true, hidden: true }]));
    expect(typeNamed(types, ' guard ', true, name)).toMatchObject({ id: 'own-1', hidden: false });
    expect(typeNamed(types, 'Guard', false, name).id).not.toBe('own-1'); // a daily one is another type
    expect(typeNamed(types, 'Rent', true, name).id).toBe('rent');
    expect(typeNamed(types, 'Boda delivery', false, name)).toMatchObject({ name: 'Boda delivery', monthly: false, builtin: false });
  });

  it('a cost keeps its name and kind when the list of names was replaced by another phone', () => {
    const guard = typeNamed(readCostTypes(null), 'Waardiye - habeen', true, name);
    expect(guard.id.length).toBeLessThan(80); // the database's limit
    expect(findType(readCostTypes(null), guard.id)).toEqual(guard);
    expect(typeNamed([], 'x'.repeat(60), true, name).id.length).toBeLessThan(80);
    expect(findType(readCostTypes(null), 'own-mc1x2ab3')).toBeUndefined(); // made by an older version
  });

  it('typing "Other" as a name does not add a second Other chip', () => {
    expect(typeNamed(readCostTypes(null), 'Other', false, name)).toMatchObject({ id: 'other', hidden: true });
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

describe('monthly costs: each day carries its share', () => {
  // December has 31 days, November 30.
  const paid = [
    { amount: 900000, created_at: dbTime(new Date(2026, 11, 1, 8)) }, // rent, December
    { amount: 1240000, created_at: dbTime(new Date(2026, 11, 3, 9)) }, // staff pay, December
    { amount: 600000, created_at: dbTime(new Date(2026, 10, 1, 8)) }, // rent, November
  ];

  it('gives one day its month ÷ the days in that month', () => {
    const day = daysBetween(new Date(2026, 11, 22), new Date(2026, 11, 23));
    expect(day).toHaveLength(1);
    expect(monthlyShare(paid, day)).toBe(Math.round(2140000 / 31));
  });

  it('adds up days in two months, each with its own month', () => {
    const days = daysBetween(new Date(2026, 10, 29), new Date(2026, 11, 3)); // 29, 30 Nov, 1, 2 Dec
    expect(days).toHaveLength(4);
    expect(monthlyShare(paid, days)).toBe(Math.round((2 * 600000) / 30 + (2 * 2140000) / 31));
  });

  it('a whole month carries all of it, and a month with nothing written carries nothing', () => {
    expect(monthlyShare(paid, daysBetween(new Date(2026, 11, 1), new Date(2027, 0, 1)))).toBe(2140000);
    expect(monthlyShare(paid, daysBetween(new Date(2026, 9, 1), new Date(2026, 9, 8)))).toBe(0);
  });
});

import { expect, it } from 'vitest';
import { isCounted, isFinished } from './noStock';

it('chicken, fish and milk have stock in a meat shop, the rest does not', () => {
  const stock = (name: string, category: string | null) => isCounted({ name, category });
  for (const [name, category] of [
    ['Whole chicken', 'Chicken'], ['My own wings', 'Chicken'], ['Fish', 'Fish & other'], ['Tilapia', 'Fish & other'],
    ['Camel milk', 'Milk'], ['Cow milk', 'My own group'], ['Chicken breast', null],
  ] as const) expect(stock(name, category), name).toBe(true);
  for (const [name, category] of [
    ['Goat liver', 'Goat'], ['Beef mince', 'Beef'], ['Camel with bone', 'Camel'], ['Duck meat', 'Fish & other'],
    ['Turkey meat', 'Fish & other'], ['Goat liver', 'My own group'], ['Something', null],
  ] as const) expect(stock(name, category), name).toBe(false);
});

it('what has stock is never finished, also when it was marked so before', () => {
  expect(isFinished({ name: 'Goat liver', category: 'Goat', sold_out_on: 'finished' })).toBe(true);
  expect(isFinished({ name: 'Fish', category: 'Fish & other', sold_out_on: 'finished' })).toBe(false);
  expect(isFinished({ name: 'Goat liver', category: 'Goat', sold_out_on: '2026-12-26' })).toBe(false);
});

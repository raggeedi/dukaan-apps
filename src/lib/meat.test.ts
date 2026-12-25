import { afterEach, expect, test } from 'vitest';
import { setLang } from '../i18n/i18n';
import type { Shop } from '../db/schema';
import { foodName } from './foodNames';
import { MEAT_CATEGORIES, MEAT_KINDS, isMeatShop, shouldMarkMeat, withMeat, withoutMeat } from './meat';
import { categoryOf, kindById, photoGroups, writeName } from './productNames';
import { photoForName } from './shopPhotos';
import { applyShopSettings } from './shopMoney';

const shop = (categories: string[]) => applyShopSettings({ categories: JSON.stringify(categories) } as Shop);
afterEach(() => {
  setLang('en');
  shop([]);
});

test('everything on the ready list has a picture, and its saved name finds it in both languages', () => {
  for (const k of MEAT_KINDS) {
    expect(kindById(k.id)?.label, k.id).toBe(k.label);
    for (const lang of ['en', 'so'] as const) {
      const saved = writeName({ kind: k.id, company: '', size: '' }, lang);
      expect(photoForName(saved)?.id, saved).toBe(k.id);
      // Saved on an English phone, it reads Somali on a Somali one, and back.
      for (const other of ['en', 'so'] as const) {
        setLang(other);
        expect(foodName(saved)).toBe(writeName({ kind: k.id, company: '', size: '' }, other));
      }
    }
  }
});

test('only a shop with all the meat categories is a meat shop', () => {
  shop(['Chicken', 'Bakhuur']);
  expect(isMeatShop()).toBe(false);
  expect(categoryOf('goat-liver')).toBe('Food');
  expect(photoGroups().length).toBeGreaterThan(10);

  // A big shop with a meat counter typed these itself: it keeps its barcodes.
  shop(['Beef', 'Goat', 'Chicken']);
  expect(isMeatShop()).toBe(false);

  shop(['Bakhuur', ...MEAT_CATEGORIES]);
  expect(isMeatShop()).toBe(true);
  expect(photoGroups().map((g) => g.title)).toEqual(['Meat & milk']);
  expect(photoGroups()[0].photos.filter((p) => /milk/i.test(p.label)).map((p) => p.id)).toEqual(['camel-milk', 'cow-milk']);
  expect(categoryOf('goat-liver')).toBe('Goat');
  expect(categoryOf('water')).toBe('Drinks');
});

test('a shop that sells only meat is marked again, a shop with other things never', () => {
  const goat = { name: 'Goat with bone', category: 'Goat', unit: 'kg' };
  const goatAsFood = { ...goat, category: 'Food' };
  const milk = { name: 'camel milk', category: 'Fish & other', unit: 'litre' };
  const soap = { name: 'Soap', category: 'Home', unit: 'piece' };
  expect(shouldMarkMeat([], [goat, milk], null)).toBe(true);
  expect(shouldMarkMeat([], [goatAsFood, milk], null)).toBe(true); // milk by the litre: a meat shop
  expect(shouldMarkMeat([], [goatAsFood], null)).toBe(false);
  expect(shouldMarkMeat([], [goat, milk, soap], null)).toBe(false);
  expect(shouldMarkMeat([], [], null)).toBe(false);
  expect(shouldMarkMeat([], [], 'meat')).toBe(true); // the answer at sign-up
  expect(shouldMarkMeat([], [goat], 'all')).toBe(false); // changed by the owner
  expect(shouldMarkMeat(withMeat(['Bakhuur']), [goat], 'meat')).toBe(false); // already is one
});

test('a meat shop that becomes another shop keeps only the groups it uses', () => {
  const meat = withMeat(['Bakhuur']);
  expect(withoutMeat(meat, ['Goat', 'Fish & other'])).toEqual(['Bakhuur', 'Goat']);
  shop(withoutMeat(meat, MEAT_CATEGORIES));
  expect(isMeatShop()).toBe(false);
});

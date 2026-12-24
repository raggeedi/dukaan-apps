import { afterEach, expect, test } from 'vitest';
import { setLang } from '../i18n/i18n';
import type { Shop } from '../db/schema';
import { foodName } from './foodNames';
import { MEAT_CATEGORIES, MEAT_KINDS, isMeatShop } from './meat';
import { categoryOf, firstKinds, kindById, photoGroups, writeName } from './productNames';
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
  expect(firstKinds()[0].id).toBe('water');
  expect(categoryOf('goat-liver')).toBe('Food');
  expect(photoGroups().length).toBeGreaterThan(10);

  // A big shop with a meat counter typed these itself: it keeps its barcodes.
  shop(['Beef', 'Goat', 'Chicken']);
  expect(isMeatShop()).toBe(false);

  shop(['Bakhuur', ...MEAT_CATEGORIES]);
  expect(isMeatShop()).toBe(true);
  expect(firstKinds()[0].id).toBe('beef-bone');
  expect(photoGroups().map((g) => g.title)).toEqual(['Meat & fish']);
  expect(categoryOf('goat-liver')).toBe('Goat');
  expect(categoryOf('water')).toBe('Drinks');
});

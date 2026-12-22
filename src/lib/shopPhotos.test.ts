import { existsSync } from 'node:fs';
import { expect, test } from 'vitest';
import { SHOP_PHOTOS, shopPhotoFor } from './shopPhotos';

const shown = (emoji: string, name: string) => shopPhotoFor(emoji, name)?.match(/([\w-]+)\.jpg/)?.[1] ?? null;

test('every ready-made picture has its file', () => {
  for (const p of SHOP_PHOTOS.flatMap((g) => g.photos)) {
    expect(p.url, p.id).toBeTruthy();
    expect(existsSync(`src/assets/shop/${p.id}.jpg`), p.id).toBe(true);
  }
});

test('a saved emoji shows the new picture of the same thing', () => {
  expect(shown('🍞', 'Rooti')).toBe('bread');
  expect(shown('💧', 'Water 500ml')).toBe('water');
  expect(shown('🍚', 'Rice')).toBe('rice');
  expect(shown('🍚', 'Bariis Basmati 5kg')).toBe('rice');
  expect(shown('🌽', 'Maize flour 2kg')).toBe('flour');
  expect(shown('🛢️', 'Saliid 1L')).toBe('oil');
  expect(shown('☕', 'Shaah')).toBe('tea');
  expect(shown('🧴', 'Omo 500g')).toBe('washing-powder');
});

test('an emoji that could be something else keeps its emoji', () => {
  expect(shown('🍚', 'Sugar 1kg')).toBeNull();
  expect(shown('🍚', 'Sonkor')).toBeNull();
  expect(shown('🛢️', 'Motor oil')).toBeNull();
  expect(shown('🥤', 'Mango juice')).toBeNull();
  expect(shown('🧼', 'Soap bar')).toBeNull();
  expect(shown('📦', 'Rice')).toBeNull();
  expect(shopPhotoFor('', 'Rice')).toBeNull();
  expect(shopPhotoFor(null, 'Rice')).toBeNull();
});

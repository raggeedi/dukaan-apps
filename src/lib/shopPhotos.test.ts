import { existsSync } from 'node:fs';
import { expect, test } from 'vitest';
import { SO } from '../i18n/so';
import { SHOP_PHOTOS, photoForName, searchPhotos, shopPhotoFor } from './shopPhotos';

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
  expect(shown('🍚', 'Sugar 1kg')).toBe('sugar');
  expect(shown('🧼', 'Soap bar')).toBe('soap-bar');
  expect(shown('🌽', 'Maize flour 2kg')).toBe('flour');
  expect(shown('🛢️', 'Saliid 1L')).toBe('oil');
  expect(shown('☕', 'Shaah')).toBe('tea');
  expect(shown('🧴', 'Omo 500g')).toBe('washing-powder');
});

test('an emoji that could be something else keeps its emoji', () => {
  expect(shown('🍚', 'Popcorn')).toBeNull();
  expect(shown('🛢️', 'Motor oil')).toBeNull();
  expect(shown('🥤', 'Mango juice')).toBeNull();
  expect(shown('🥚', 'Chicken eggs')).toBeNull();
});

const named = (name: string) => photoForName(name)?.id ?? null;

test('each picture is found by its own name, in English and Somali', () => {
  for (const p of SHOP_PHOTOS.flatMap((g) => g.photos)) {
    expect(named(p.label), p.label).toBe(p.id);
    expect(named(SO[p.label]), SO[p.label]).toBe(p.id);
    expect(searchPhotos(p.label).map((x) => x.id)).toContain(p.id);
  }
});

test('a new product with no picture chosen gets the one that fits its name', () => {
  expect(shown('📦', 'Sonkor 1kg')).toBe('sugar');
  expect(shopPhotoFor('', 'Rice')).toContain('rice');
  expect(shopPhotoFor(null, 'Rice')).toContain('rice');
  expect(shown('📦', 'OMO 500g')).toBe('washing-powder');
  expect(named('Fanta 500ml')).toBe('soda');
  expect(named('Baby lotion 200ml')).toBe('baby-lotion');
  expect(named('Hair oil')).toBe('hair-oil');
  expect(named('Caano geel 1L')).toBe('camel-milk');
  expect(named('Maize flour 2kg')).toBe('flour');
  expect(named('Pressure cooker 5L')).toBe('pressure-cooker');
  expect(named('Tea cup')).toBe('mug');
});

test('meat pictures: each cut its own, and other things never look like meat', () => {
  expect(named('Beef with bone')).toBe('beef-bone');
  expect(named('Mutton')).toBe('goat-boneless');
  expect(named('Hilib ari')).toBe('goat-boneless');
  expect(named('Mutton liver')).toBe('goat-liver');
  expect(named('Chicken wings 1kg')).toBe('chicken-wings');
  expect(named('Beer')).toBeNull(); // liver in Somali, but a drink in English
  expect(named('Kidney beans 400g')).toBe('beans');
  expect(named('Cod liver oil')).toBe('oil');
  expect(named('Hilib geel')).toBe('camel-boneless');
  expect(named('Camel milk')).toBe('camel-milk');
});

test('a name that only looks like something else gets no picture', () => {
  for (const name of ['', 'Water tank', 'Rice cooker', 'Motor oil', 'Chicken eggs', 'Ukun', 'Airtime 1000', 'Price tag', 'Teapot', '600123']) {
    expect(named(name), name).toBeNull();
  }
});

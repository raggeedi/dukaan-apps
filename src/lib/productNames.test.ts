import { afterEach, describe, expect, test } from 'vitest';
import { setLang } from '../i18n/i18n';
import { CATEGORIES } from './categories';
import { KINDS, categoryOf, cleanSize, companiesOf, joinChoices, nameInMyLanguage, readName, sizesOf, usedBefore, writeName } from './productNames';
import { photoForName } from './shopPhotos';

afterEach(() => setLang('en'));

test('the name is written the way people say it in each language', () => {
  const water = { kind: 'water', company: 'Dasani', size: '500ml' };
  expect(writeName(water, 'en')).toBe('Dasani water 500ml');
  expect(writeName(water, 'so')).toBe('Biyo Dasani 500ml');
  expect(writeName({ kind: 'onion', company: '', size: '' }, 'en')).toBe('Onions');
  expect(writeName({ kind: 'onion', company: '', size: '' }, 'so')).toBe('Basal');
  expect(writeName({ kind: 'tv', company: 'LG', size: '32"' }, 'en')).toBe('LG TV 32"');
});

describe('every name made by tapping', () => {
  const made = KINDS.flatMap((k) =>
    ['', ...companiesOf(k.id, 'UG')].flatMap((company) => ['', ...sizesOf(k.id)].map((size) => ({ kind: k.id, company, size }))),
  );
  test.each(['en', 'so'] as const)('%s: is read back, and shows the right picture', (lang) => {
    const wrong = made.flatMap((parts) => {
      const name = writeName(parts, lang);
      const read = readName(name);
      const picture = photoForName(name)?.id;
      const same = read?.kind === parts.kind && read.company === parts.company && read.size === parts.size;
      return same && picture === parts.kind ? [] : [`${name}: ${JSON.stringify(read)} ${picture}`];
    });
    expect(wrong).toEqual([]);
  });
  test('goes from one language to the other and back', () => {
    for (const parts of made) {
      setLang('so');
      const so = nameInMyLanguage(writeName(parts, 'en'));
      expect(so).toBe(writeName(parts, 'so'));
      setLang('en');
      expect(nameInMyLanguage(so)).toBe(writeName(parts, 'en'));
    }
  });
});

test('a name from another shop comes in the phone’s language, also with a company we do not know', () => {
  setLang('so');
  expect(nameInMyLanguage('Zamzam water 1.5L')).toBe('Biyo Zamzam 1.5L');
  expect(nameInMyLanguage('Biyo Zamzam 1.5L')).toBe('Biyo Zamzam 1.5L');
  setLang('en');
  expect(nameInMyLanguage('Biyo Zamzam 1.5L')).toBe('Zamzam water 1.5L');
});

test('names that say something else stay as they are', () => {
  setLang('so');
  for (const name of ['Coca Cola 500ml', 'Orange juice 1L', 'Baby soap 100g', 'Water tank', 'Eggs', '']) {
    expect(nameInMyLanguage(name)).toBe(name);
  }
});

test('a typed size is made tidy', () => {
  expect(cleanSize('500 ML')).toBe('500ml');
  expect(cleanSize('1,5 l')).toBe('1.5L');
  expect(cleanSize(' 2 KG ')).toBe('2kg');
  expect(cleanSize('24 x 500 ml')).toBe('24x500ml');
  expect(cleanSize('xl')).toBe('XL');
  expect(cleanSize('Big one')).toBe('Big one');
});

test('a company and size the shop typed are offered again', () => {
  const used = usedBefore('water', ['Zamzam water 700ml', 'Biyo Zamzam 5L', 'Dasani water 500ml', 'Zamzam rice']);
  expect(used.companies).toEqual(['Zamzam', 'Dasani']);
  expect(used.sizes).toEqual(['700ml', '5L', '500ml']);
  expect(joinChoices(used.companies, ['dasani', 'Aquafina'])).toEqual(['Zamzam', 'Dasani', 'Aquafina']);
});

test('every thing goes in a ready-made category', () => {
  for (const k of KINDS) expect(CATEGORIES.map((c) => c.id)).toContain(categoryOf(k.id));
});

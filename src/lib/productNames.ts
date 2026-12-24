import { getLang, type Lang } from '../i18n/i18n';
import { SO } from '../i18n/so';
import { SHOP_PHOTOS, hasPhotoWord, type ShopPhoto } from './shopPhotos';
import { MEAT_KINDS, isMeatShop, meatKind } from './meat';
import type { Unit } from './units';

// Making a product's name by tapping: what is it → which company → what size.
// The app writes "Dasani water 500ml", or "Biyo Dasani 500ml" in Somali.
//
// What is it: the things that have a ready-made picture (shopPhotos.ts), so the
// picture always fits. Companies and sizes to tap are in the list below. A
// company or size a shop typed itself is read back from its product names, so
// it is offered next time, on every phone of the shop and with no internet.

type Choices = {
  // Companies sold everywhere, then those of one country (Somaliland uses SO).
  // No company list = that step is skipped (onions have no company).
  brands?: string;
  UG?: string;
  SO?: string;
  sizes?: string;
  by?: Unit[]; // can also be sold loose: by the kg, metre or yard
};

const KG: Unit[] = ['kg'];
const LENGTH: Unit[] = ['metre', 'yard'];
const PACKS = '250g|500g|1kg|2kg|5kg|10kg|25kg|50kg';
const SMALL_PACKS = '50g|100g|250g|500g|1kg';
const BOTTLES = '250ml|300ml|330ml|350ml|500ml|1L|1.25L|1.5L|2L';
const TUBES = '50ml|75ml|100ml|140ml|200ml';
const LOTIONS = '50ml|100ml|200ml|250ml|400ml|500ml';
const CLOTHES = 'S|M|L|XL|XXL';
const SHOE_SIZES = '36|37|38|39|40|41|42|43|44|45';
const PHONES = 'Samsung|Tecno|Infinix|Itel|Xiaomi|Oppo|Apple';

// By picture id. Things not in this list have no company and no size to pick:
// one tap writes the name ("Hammer").
const CHOICES: Record<string, Choices> = {
  // Drinks
  water: { brands: 'Dasani|Aquafina', UG: 'Rwenzori|Riham', sizes: '330ml|500ml|600ml|1L|1.5L|5L|18.9L|20L' },
  soda: { brands: 'Coca-Cola|Pepsi|Fanta|Sprite|Mirinda|7Up|Mountain Dew', UG: 'Riham|Novida|Stoney|Krest', sizes: BOTTLES },
  juice: { brands: 'Minute Maid|Rani|Sunquick|Tropicana|Ceres', UG: 'Splash|Oner', sizes: '200ml|250ml|300ml|400ml|500ml|1L|1.5L|2L' },
  'energy-drink': { brands: 'Red Bull|Monster|Sting|Predator', UG: 'Rock Boom', sizes: '250ml|330ml|400ml|500ml' },
  milk: { brands: 'Nido|Anchor|Almarai|Nestle', UG: 'Fresh Dairy|Jesa|Lato', sizes: '200ml|250ml|500ml|1L|400g|900g|2.5kg' },
  'cow-milk': { sizes: '250ml|500ml|1L|2L|5L' },
  'camel-milk': { sizes: '250ml|500ml|1L|2L|5L' },
  'condensed-milk': { brands: 'Nestle|Rainbow', sizes: '170g|395g|397g|1kg' },
  yoghurt: { brands: 'Almarai|Activia', UG: 'Jesa|Fresh Dairy|Lato', sizes: '150ml|250ml|500ml|1L' },
  cheese: { brands: 'Kiri|Puck|Almarai|Kraft', sizes: '120g|200g|250g|500g|1kg' },
  butter: { brands: 'Lurpak|Anchor|Almarai', sizes: '100g|200g|250g|400g|500g' },
  tea: { brands: 'Lipton|Ahmad Tea|Brooke Bond', UG: 'Mukwano|Kericho Gold', sizes: SMALL_PACKS, by: KG },
  coffee: { brands: 'Nescafe', UG: 'Star|Good African', sizes: '2g|50g|100g|200g|250g|500g|1kg', by: KG },
  // Food
  rice: { brands: 'Basmati|Pakistan|India|Thailand', UG: 'Super|Kaiso', sizes: '1kg|2kg|5kg|10kg|20kg|25kg|50kg', by: KG },
  flour: { brands: 'Azam', UG: 'Bakhresa|Mandela', sizes: '1kg|2kg|5kg|10kg|25kg|50kg', by: KG },
  sugar: { brands: '', UG: 'Kakira|Lugazi|Kinyara', sizes: '500g|1kg|2kg|5kg|25kg|50kg', by: KG },
  salt: { brands: '', UG: 'Kensalt|Habari', sizes: '200g|500g|1kg', by: KG },
  oil: { brands: 'Sunflower|Vegetable', UG: 'Fortune|Mukwano|Sunseed|Golden Fry|Roki', sizes: '250ml|500ml|1L|2L|3L|5L|10L|20L' },
  ghee: { brands: '', sizes: '250g|500g|1kg|2kg', by: KG },
  bread: { brands: '', sizes: '400g|500g|800g|1kg' },
  buns: {},
  macaroni: { brands: 'Santa Lucia|Barilla', sizes: '400g|500g|1kg|5kg' },
  spaghetti: { brands: 'Santa Lucia|Barilla', sizes: '400g|500g|1kg' },
  noodles: { brands: 'Indomie|Maggi', sizes: '70g|75g|120g' },
  oats: { brands: 'Quaker', sizes: '400g|500g|1kg' },
  maize: { sizes: PACKS, by: KG },
  wheat: { sizes: PACKS, by: KG },
  beans: { sizes: PACKS, by: KG },
  lentils: { sizes: PACKS, by: KG },
  'green-peas': { sizes: '400g|500g|1kg', by: KG },
  chickpeas: { sizes: '400g|500g|1kg', by: KG },
  'tinned-beans': { brands: 'Heinz', sizes: '400g|415g' },
  tuna: { brands: '', sizes: '95g|140g|160g|170g|185g|200g' },
  sardines: { brands: '', sizes: '125g|155g|425g' },
  'tomato-paste': { brands: '', sizes: '70g|210g|400g|800g' },
  ketchup: { brands: 'Heinz', sizes: '250g|340g|500g|1kg' },
  mayonnaise: { brands: 'Heinz|Hellmanns', sizes: '250ml|400ml|500ml|1L' },
  'chilli-sauce': { brands: 'Heinz', sizes: '100g|250g|400g' },
  margarine: { brands: 'Blue Band', UG: 'Prestige', sizes: '100g|250g|500g|1kg' },
  'corn-flakes': { brands: 'Kelloggs|Weetabix', sizes: '250g|375g|500g|1kg' },
  honey: { brands: '', sizes: '250g|500g|1kg' },
  jam: { brands: 'Zesta', sizes: '200g|300g|500g|1kg' },
  'chocolate-spread': { brands: 'Nutella', sizes: '200g|350g|400g|750g' },
  meat: { by: KG },
  chicken: { sizes: '1kg|1.2kg', by: KG },
  fish: { by: KG },
  // Spices & nuts
  'black-pepper': { sizes: SMALL_PACKS, by: KG },
  'chilli-powder': { sizes: SMALL_PACKS, by: KG },
  turmeric: { sizes: SMALL_PACKS, by: KG },
  'curry-powder': { sizes: SMALL_PACKS, by: KG },
  peanuts: { sizes: SMALL_PACKS, by: KG },
  almonds: { sizes: SMALL_PACKS, by: KG },
  cashews: { sizes: SMALL_PACKS, by: KG },
  raisins: { sizes: SMALL_PACKS, by: KG },
  dates: { sizes: '250g|500g|1kg|5kg', by: KG },
  frankincense: { sizes: SMALL_PACKS, by: KG },
  // Snacks & sweets
  biscuits: { brands: 'Oreo|Digestive|Marie|Britannia', sizes: '50g|100g|200g|400g' },
  crisps: { brands: 'Lays|Pringles|Doritos|Cheetos', sizes: '25g|50g|100g|165g|200g' },
  sweets: { brands: '', sizes: '100g|500g|1kg', by: KG },
  chocolate: { brands: 'KitKat|Snickers|Twix|Mars|Galaxy|Cadbury', sizes: '25g|40g|50g|100g' },
  'chewing-gum': { brands: 'Orbit|Big G|PK' },
  'ice-cream': { brands: '', sizes: '100ml|500ml|1L|2L' },
  // Fruit & vegetables: no company, by the kg or by the piece
  ...Object.fromEntries(['tomato', 'onion', 'potato', 'carrot', 'pepper', 'cabbage', 'banana', 'orange', 'apple', 'mango'].map((id) => [id, { by: KG }])),
  // Home & cleaning
  'washing-powder': { brands: 'Omo|Ariel|Persil|Tide|Surf', UG: 'Nomi|Magic|Sunlight', sizes: '45g|100g|200g|500g|1kg|2kg|5kg' },
  'soap-bar': { brands: 'Lux|Lifebuoy|Dettol|Dove|Geisha|Imperial Leather', UG: 'Mukwano|White Star', sizes: '70g|100g|125g|175g|225g|800g|1kg' },
  'dish-soap': { brands: 'Fairy|Sunlight|Axion', sizes: '400g|500ml|750ml|1L' },
  bleach: { brands: 'Clorox|Jik', sizes: '250ml|500ml|750ml|1L|2L|4L' },
  'fabric-softener': { brands: 'Comfort|Downy|Sta-Soft', sizes: '500ml|750ml|1L|2L|3L' },
  cleaner: { brands: 'Dettol|Harpic|Vim', sizes: '500ml|750ml|1L' },
  tissue: { brands: 'Fine|Kleenex|Rosy', UG: 'Nice & Soft' },
  buckets: { sizes: '5L|10L|15L|20L' },
  jerrycan: { sizes: '3L|5L|10L|20L' },
  'bin-bags': { sizes: '30L|50L|100L' },
  // Kitchen
  pot: { sizes: '2L|3L|5L|10L' },
  'pressure-cooker': { sizes: '3L|5L|7L|10L' },
  flask: { sizes: '500ml|1L|1.8L|3L' },
  'electric-kettle': { brands: 'Philips|Geepas|Nova', sizes: '1.5L|1.8L|2L' },
  blender: { brands: 'Philips|Geepas|Moulinex', sizes: '1.5L|2L' },
  microwave: { brands: 'LG|Samsung|Hisense', sizes: '20L|25L|30L' },
  fridge: { brands: 'LG|Samsung|Hisense|Beko', sizes: '90L|120L|200L|300L|400L' },
  'washing-machine': { brands: 'LG|Samsung|Hisense|Beko', sizes: '6kg|7kg|8kg|10kg' },
  // Fabric
  carpet: { by: LENGTH },
  curtains: { by: LENGTH },
  fabric: { by: LENGTH },
  // Beauty & body
  shampoo: { brands: 'Sunsilk|Pantene|Head & Shoulders|Clear', sizes: LOTIONS },
  lotion: { brands: 'Nivea|Vaseline|Dove', UG: 'Movit', sizes: LOTIONS },
  'face-cream': { brands: 'Nivea|Ponds|Olay', sizes: '25g|50g|50ml|100ml' },
  'petroleum-jelly': { brands: 'Vaseline', UG: 'Movit|Samona', sizes: '50g|100g|250g|500g' },
  toothpaste: { brands: 'Colgate|Signal|Sensodyne|Close Up|Aquafresh', UG: 'Delident', sizes: TUBES },
  toothbrush: { brands: 'Colgate|Oral-B|Signal' },
  deodorant: { brands: 'Nivea|Rexona|Dove|Axe', sizes: '50ml|150ml|200ml' },
  perfume: { brands: '', sizes: '30ml|50ml|100ml' },
  'hair-oil': { brands: 'Dabur Amla|Parachute|Vatika', sizes: '100ml|200ml|300ml' },
  'hair-gel': { brands: 'Eco|Gatsby', UG: 'Movit', sizes: '150g|250g|500g|1kg' },
  razor: { brands: 'Gillette|Bic' },
  pads: { brands: 'Always|Kotex|Softcare', sizes: '8pcs|10pcs' },
  nappies: { brands: 'Pampers|Huggies|Molfix|Softcare', sizes: 'S|M|L|XL|XXL' },
  'wet-wipes': { brands: 'Huggies|Pampers|Johnsons', sizes: '40pcs|64pcs|72pcs|80pcs|120pcs' },
  'baby-lotion': { brands: 'Johnsons', sizes: '100ml|200ml|300ml|500ml' },
  'baby-milk': { brands: 'NAN|S-26|Aptamil|Similac', sizes: '400g|800g|900g' },
  // Health
  tablets: { brands: 'Panadol|Brufen', sizes: '100mg|250mg|400mg|500mg' },
  'cough-syrup': { brands: '', sizes: '60ml|100ml|125ml' },
  sanitiser: { brands: 'Dettol', sizes: '50ml|100ml|500ml|1L' },
  // Clothes & shoes
  shirt: { brands: '', sizes: CLOTHES },
  shirts: { brands: '', sizes: CLOTHES },
  jeans: { brands: '', sizes: '28|30|32|34|36|38|40' },
  shoes: { brands: 'Nike|Adidas|Puma', sizes: SHOE_SIZES },
  sandals: { brands: '', sizes: SHOE_SIZES },
  // School
  notebook: { brands: 'Picfare', sizes: '48pg|64pg|96pg|200pg' },
  pens: { brands: 'Bic|Nataraj' },
  pencils: { brands: 'Nataraj|Staedtler' },
  // Phone & electric
  phone: { brands: `${PHONES}|Nokia`, sizes: '32GB|64GB|128GB|256GB' },
  charger: { brands: `${PHONES}|Oraimo`, sizes: '10W|18W|25W|45W' },
  cable: { brands: `${PHONES}|Oraimo`, sizes: '1m|2m' },
  'power-bank': { brands: 'Oraimo|Anker|Xiaomi', sizes: '10000mAh|20000mAh|30000mAh' },
  earbuds: { brands: 'Oraimo|Apple|Samsung|JBL' },
  headphones: { brands: 'Oraimo|JBL|Sony' },
  'phone-case': { brands: PHONES },
  speaker: { brands: 'JBL|Oraimo|Sony' },
  tv: { brands: 'Samsung|LG|Hisense|TCL|Sony', sizes: '24"|32"|43"|50"|55"|65"' },
  laptop: { brands: 'HP|Dell|Lenovo|Apple' },
  tablet: { brands: 'Samsung|Apple|Lenovo', sizes: '32GB|64GB|128GB' },
  'usb-drive': { brands: 'SanDisk|Kingston|HP', sizes: '8GB|16GB|32GB|64GB|128GB' },
  router: { brands: 'TP-Link|Huawei|Tenda' },
  batteries: { brands: 'Eveready|Energizer|Duracell|Tiger' },
  'light-bulb': { brands: 'Philips|Tronic', sizes: '5W|7W|9W|12W|15W|20W' },
  'extension-cable': { sizes: '2m|3m|5m|10m' },
  'solar-panel': { sizes: '50W|100W|150W|200W|300W|550W' },
  // Hardware
  nails: { by: KG },
  paint: { brands: '', UG: 'Sadolin|Plascon', sizes: '1L|4L|20L' },
  cement: { brands: '', UG: 'Tororo|Hima|Simba', sizes: '25kg|50kg' },
  hose: { sizes: '10m|20m|30m|50m', by: ['metre'] },
};

const words = (list: string | undefined) => (list ? list.split('|') : []);

export const KINDS: ShopPhoto[] = SHOP_PHOTOS.flatMap((g) => g.photos);
export const kindById = (id: string) => KINDS.find((k) => k.id === id);

// The things small shops sell most: shown first, also right in the form.
export const COMMON_KINDS = ['water', 'soda', 'juice', 'milk', 'rice', 'sugar', 'flour', 'oil', 'spaghetti', 'tea', 'biscuits', 'soap-bar', 'washing-powder', 'tomato-paste', 'tissue']
  .map((id) => kindById(id)!);

// What to show first in this shop: a meat shop sees its meat, not water and soda.
export const firstKinds = () => (isMeatShop() ? MEAT_KINDS.map((k) => kindById(k.id)!) : COMMON_KINDS);
// The picture groups: in a meat shop only its own. (Searching still finds
// everything, for the meat shop that also sells charcoal or soda.)
export const photoGroups = () => (isMeatShop() ? [{ title: 'Meat & fish' as const, photos: firstKinds() }] : SHOP_PHOTOS);
// How a thing made in one tap is usually sold: goat liver by the kg, a hammer by the piece.
export const usualUnit = (id: string): Unit | undefined => meatKind(id)?.unit;

export const asksCompany = (id: string) => CHOICES[id]?.brands !== undefined;
export const asksSize = (id: string) => !!(CHOICES[id]?.sizes || CHOICES[id]?.by);
export const looseUnits = (id: string): Unit[] => CHOICES[id]?.by ?? [];
// One tap writes the name: nothing to choose, or a meat shop's own thing, sold loose there.
export const oneTap = (id: string) => (isMeatShop() && !!meatKind(id)) || (!asksCompany(id) && !asksSize(id));
export const sizesOf = (id: string) => words(CHOICES[id]?.sizes);

// Companies to tap: the country's own first.
export function companiesOf(id: string, country = ''): string[] {
  const c = CHOICES[id];
  if (!c) return [];
  const local = country === 'UG' ? c.UG : country === 'SO' || country === 'SL' ? c.SO : '';
  return [...words(local), ...words(c.brands)];
}
const isKnownCompany = (id: string, company: string) => {
  const c = CHOICES[id];
  const all = c ? [...words(c.brands), ...words(c.UG), ...words(c.SO)] : [];
  return all.some((b) => b.toLowerCase() === company.toLowerCase());
};

// Which category the product goes in.
const GRAINS = ['rice', 'flour', 'sugar', 'oats', 'maize', 'wheat', 'beans', 'lentils', 'green-peas', 'chickpeas'];
const DAIRY = ['milk', 'cow-milk', 'camel-milk', 'condensed-milk', 'yoghurt', 'cheese', 'butter'];
const CLOTH = ['carpet', 'curtains', 'pillow', 'bed-sheets', 'blankets', 'towels', 'fabric'];
const GROUP_CATEGORY: Partial<Record<string, string>> = {
  Food: 'Food',
  'Meat & fish': 'Food',
  'Spices & nuts': 'Food',
  'Snacks & sweets': 'Snacks & sweets',
  'Fruit & vegetables': 'Fruit & vegetables',
  Drinks: 'Drinks',
  'Home & cleaning': 'Home',
  Kitchen: 'Home',
  'Furniture & fabric': 'Home',
  'Beauty & body': 'Beauty & body',
  Health: 'Health',
  'Clothes & shoes': 'Clothes & shoes',
  'Phone & electric': 'Phone & airtime',
  Hardware: 'Hardware',
};
export function categoryOf(id: string): string {
  const meat = isMeatShop() && meatKind(id);
  if (meat) return meat.category;
  if (GRAINS.includes(id)) return 'Grains & flour';
  if (DAIRY.includes(id)) return 'Milk & eggs';
  if (CLOTH.includes(id)) return 'Carpets & fabric';
  const group = SHOP_PHOTOS.find((g) => g.photos.some((p) => p.id === id));
  return GROUP_CATEGORY[group?.title ?? ''] ?? 'Other';
}

export type NameParts = { kind: string; company: string; size: string };

const oneSpace = (s: string) => s.trim().replace(/\s+/g, ' ');

// "Water" → "water" after a company, but "TV" and "T-shirt" keep their capitals.
const small = (label: string) => (/^\p{Lu}\p{Ll}/u.test(label) ? label[0].toLowerCase() + label.slice(1) : label);

// English: "Dasani water 500ml". Somali puts the thing first: "Biyo Dasani 500ml".
export function writeName({ kind, company, size }: NameParts, lang: Lang = getLang()): string {
  const label = kindById(kind)?.label;
  if (!label) return oneSpace(`${company} ${size}`);
  if (lang === 'so') return oneSpace(`${SO[label]} ${company} ${size}`);
  return oneSpace(`${company} ${company.trim() ? small(label) : label} ${size}`);
}

// "500 ML" → "500ml", "1,5 l" → "1.5L", "1 KG" → "1kg".
const SIZE_UNITS = ['ml', 'cl', 'L', 'mg', 'g', 'kg', 'GB', 'TB', 'W', 'V', 'mAh', 'mm', 'cm', 'm', 'pg', 'pcs', '"'];
const NUMBER = '\\d+(?:[.,]\\d+)?';
const SIZE = new RegExp(`^(${NUMBER}(?:x${NUMBER})?)(${SIZE_UNITS.join('|')})?$`, 'i');
const LETTER_SIZE = /^(XS|S|M|L|XL|XXL|XXXL|A[345])$/;
export function cleanSize(text: string): string {
  const joined = text.trim().replace(/[×*]/g, 'x').replace(/\s*x\s*(?=\d)/gi, 'x').replace(/(\d)\s+(?=\D)/g, '$1');
  const m = joined.match(SIZE);
  if (m) return m[1].replace(/,/g, '.') + (SIZE_UNITS.find((u) => u.toLowerCase() === m[2]?.toLowerCase()) ?? '');
  return LETTER_SIZE.test(joined.toUpperCase()) ? joined.toUpperCase() : oneSpace(text);
}
const isSize = (word: string) => SIZE.test(word) || LETTER_SIZE.test(word);

// Reads a name back into its parts, in either language, or null when it does
// not look like one of ours. The longest thing wins: "Hair oil", not "Oil".
export function readName(name: string): NameParts | null {
  const all = oneSpace(name).split(' ');
  const size = all.length > 1 && isSize(all[all.length - 1]) ? all.pop()! : '';
  const rest = all.join(' ');
  const lower = rest.toLowerCase();
  let best: NameParts | null = null;
  let longest = 0;
  for (const k of KINDS) {
    const en = k.label.toLowerCase();
    const so = SO[k.label].toLowerCase();
    if (en.length > longest && (lower === en || lower.endsWith(` ${en}`))) {
      best = { kind: k.id, company: rest.slice(0, rest.length - en.length).trim(), size };
      longest = en.length;
    }
    if (so.length > longest && (lower === so || lower.startsWith(`${so} `))) {
      best = { kind: k.id, company: rest.slice(so.length).trim(), size };
      longest = so.length;
    }
  }
  return best;
}

// Words before "water" or "soap" that say what kind it is, not who made it.
// Such a name stays as it is: "Orange juice" must not become "Casiir Orange".
const DESCRIBING = /\b(baby|body|toilet|hand|liquid|brown|white|black|red|green|yellow|blue|long|short|small|big|large|mini|sweet|dry|dried|fresh|frozen|hot|cold|whole|mixed|men|women|kids|with|and|of|for|yar|weyn|cad|cas|cagaar|cagaaran|madow|macaan|qoyan|iyo|ah)\b/i;

// A name from another shop, in this phone's language: a Somali phone turns
// "Dasani water 500ml" into "Biyo Dasani 500ml", and the other way round. So
// it doesn't matter which language the first shop used. Other names stay.
export function nameInMyLanguage(name: string): string {
  const parts = readName(name);
  if (!parts) return name;
  const { kind, company } = parts;
  if (company && !isKnownCompany(kind, company) && (DESCRIBING.test(company) || hasPhotoWord(company))) return name;
  return writeName(parts);
}

// Companies and sizes in this shop's own product names, most used first.
export function usedBefore(kind: string, names: string[]) {
  const companies = new Map<string, number>();
  const sizes = new Map<string, number>();
  for (const name of names) {
    const parts = readName(name);
    if (parts?.kind !== kind) continue;
    if (parts.company) companies.set(parts.company, (companies.get(parts.company) ?? 0) + 1);
    if (parts.size) sizes.set(parts.size, (sizes.get(parts.size) ?? 0) + 1);
  }
  const list = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).map(([text]) => text);
  return { companies: list(companies), sizes: list(sizes) };
}

// Puts lists together without showing the same thing twice ("omo" and "Omo").
export function joinChoices(...lists: string[][]): string[] {
  const seen = new Set<string>();
  return lists.flat().filter((x) => !seen.has(x.toLowerCase()) && !!seen.add(x.toLowerCase()));
}

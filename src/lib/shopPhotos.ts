import type { Text } from '../i18n/i18n';

// Ready-made product pictures for shops, each a 240 × 240 JPEG of about 10 KB.
// They are cut from pictures Hamza gave for the app, with the brand names on
// the packets made plain ("COLA", "SOAP"). They are part of the app, so they
// also show with no internet.
const urls = import.meta.glob<string>('../assets/shop/*.jpg', { eager: true, query: '?url', import: 'default' });

export type ShopPhoto = { id: string; label: Text; url: string };
const photo = (id: string, label: Text): ShopPhoto => ({ id, label, url: urls[`../assets/shop/${id}.jpg`] });

export const SHOP_PHOTOS: { title: Text; photos: ShopPhoto[] }[] = [
  {
    title: 'Food',
    photos: [
      photo('rice', 'Rice'),
      photo('flour', 'Flour'),
      photo('oil', 'Cooking oil'),
      photo('bread', 'Bread'),
      photo('beans', 'Beans'),
      photo('lentils', 'Lentils'),
      photo('green-peas', 'Green peas'),
      photo('tinned-beans', 'Tinned beans'),
      photo('tuna', 'Tuna'),
      photo('crisps', 'Crisps'),
    ],
  },
  {
    title: 'Fruit & vegetables',
    photos: [
      photo('tomato', 'Tomatoes'),
      photo('onion', 'Onions'),
      photo('carrot', 'Carrots'),
      photo('pepper', 'Peppers'),
      photo('cabbage', 'Cabbage'),
      photo('banana', 'Banana'),
      photo('orange', 'Oranges'),
      photo('apple', 'Apples'),
    ],
  },
  {
    title: 'Drinks',
    photos: [
      photo('water', 'Water'),
      photo('soda', 'Soda'),
      photo('milk', 'Milk'),
      photo('yoghurt', 'Yoghurt'),
      photo('tea', 'Tea'),
      photo('coffee', 'Coffee'),
    ],
  },
  {
    title: 'Home & cleaning',
    photos: [
      photo('washing-powder', 'Washing powder'),
      photo('cleaner', 'Cleaning spray'),
      photo('tissue', 'Tissue'),
      photo('buckets', 'Buckets'),
      photo('pot', 'Cooking pot'),
      photo('tubs', 'Food boxes'),
      photo('mug', 'Cup'),
      photo('towels', 'Towels'),
    ],
  },
  {
    title: 'Beauty & body',
    photos: [
      photo('shampoo', 'Shampoo'),
      photo('lotion', 'Body lotion'),
      photo('toothpaste', 'Toothpaste'),
      photo('toothbrush', 'Toothbrush'),
      photo('nappies', 'Nappies'),
      photo('baby-lotion', 'Baby lotion'),
      photo('pads', 'Pads'),
      photo('perfume', 'Perfume'),
      photo('lipstick', 'Lipstick'),
      photo('face-powder', 'Face powder'),
      photo('sanitiser', 'Hand sanitiser'),
      photo('mask', 'Face mask'),
    ],
  },
  {
    title: 'Clothes & shoes',
    photos: [
      photo('shirt', 'T-shirt'),
      photo('shirts', 'Shirts'),
      photo('fabric', 'Fabric'),
      photo('shoes', 'Shoes'),
      photo('sandals', 'Sandals'),
    ],
  },
  {
    title: 'Phone & other',
    photos: [
      photo('phone', 'Phone'),
      photo('charger', 'Charger'),
      photo('earbuds', 'Earphones'),
      photo('power-bank', 'Power bank'),
      photo('notebook', 'Notebook'),
      photo('pens', 'Pens'),
      photo('hammer', 'Hammer'),
      photo('screwdriver', 'Screwdriver'),
      photo('pliers', 'Pliers'),
      photo('drill', 'Drill'),
      photo('tape-measure', 'Tape measure'),
      photo('teddy', 'Toys'),
      photo('gift', 'Gift'),
    ],
  },
];

const urlOf = new Map(SHOP_PHOTOS.flatMap((g) => g.photos).map((p) => [p.id, p.url]));

// Products saved with an emoji show the new picture of the same thing. The
// saved product is not changed. Some emojis stand for several things (🍚 is
// rice or sugar), so those need a word in the name too; a product that fits
// nothing here keeps its emoji. The first rule that fits wins.
const RULES: { emojis: string; words?: RegExp; id: string | null }[] = [
  { emojis: '🥛', words: /yog|caano fadhi/i, id: 'yoghurt' },
  { emojis: '🥛', id: 'milk' },
  { emojis: '💧', id: 'water' },
  { emojis: '🥤🧋', words: /juice|cabb?itaan|casiir|water|biyo/i, id: null },
  { emojis: '🥤', id: 'soda' },
  { emojis: '☕🍵', words: /coffee|qaxw|kahawa/i, id: 'coffee' },
  { emojis: '☕🍵', words: /\btea\b|shaah|chai/i, id: 'tea' },
  { emojis: '🍚🌾', words: /\brice|bariis|basmati/i, id: 'rice' },
  { emojis: '🍚🌾🌽', words: /flour|\bbur\b|daqiiq/i, id: 'flour' },
  { emojis: '🛢️', words: /motor|engine|brake|matoor|gaari/i, id: null },
  { emojis: '🛢️🫙', words: /\boil\b|saliid/i, id: 'oil' },
  { emojis: '🫘', words: /lentil|cadas|misir/i, id: 'lentils' },
  { emojis: '🫘', words: /peas/i, id: 'green-peas' },
  { emojis: '🫘', words: /coffee|qaxw|\bbun\b/i, id: null },
  { emojis: '🫘', id: 'beans' },
  { emojis: '🥫', words: /tuna/i, id: 'tuna' },
  { emojis: '🥫', words: /bean|digir/i, id: 'tinned-beans' },
  { emojis: '🍞', id: 'bread' },
  { emojis: '🍅', words: /paste|sauce|ketchup|yaanyo qas/i, id: null },
  { emojis: '🍅', id: 'tomato' },
  { emojis: '🧅', id: 'onion' },
  { emojis: '🥕', id: 'carrot' },
  { emojis: '🍌', id: 'banana' },
  { emojis: '🍎', id: 'apple' },
  { emojis: '🍊', id: 'orange' },
  { emojis: '🧴🧼🧺', words: /\bomo\b|\bariel\b|detergent|washing|soap powder|saabuun bud/i, id: 'washing-powder' },
  { emojis: '🧴', words: /shampoo|shaambo/i, id: 'shampoo' },
  { emojis: '🧴', words: /baby|ilmo|carruur/i, id: 'baby-lotion' },
  { emojis: '🧴', words: /lotion|loosh|lawshan/i, id: 'lotion' },
  { emojis: '🧴', words: /perfume|cadar|barafuun/i, id: 'perfume' },
  { emojis: '🪣', id: 'buckets' },
  { emojis: '🧻', id: 'tissue' },
  { emojis: '👕', id: 'shirt' },
  { emojis: '👟', words: /sandal|dacas|kabo dabac/i, id: 'sandals' },
  { emojis: '👟', id: 'shoes' },
  { emojis: '📱', id: 'phone' },
  { emojis: '🔌', words: /charg|jaarj|shaarj|jarj/i, id: 'charger' },
  { emojis: '🔋', words: /power ?bank/i, id: 'power-bank' },
  { emojis: '✏️', words: /book|buug/i, id: 'notebook' },
  { emojis: '✏️', words: /\bpens?\b|\bbiro|qalin/i, id: 'pens' },
  { emojis: '🔨', id: 'hammer' },
  { emojis: '🪛', id: 'screwdriver' },
  { emojis: '🎁', id: 'gift' },
];

// The ready-made picture (its web address) for a product that has an emoji
// and no photo, or null when there is none for it.
export function shopPhotoFor(emoji: string | null | undefined, name: string | null | undefined): string | null {
  if (!emoji) return null;
  const rule = RULES.find((r) => r.emojis.includes(emoji) && (!r.words || r.words.test(name ?? '')));
  return (rule?.id && urlOf.get(rule.id)) || null;
}

// True for an emoji that shows as a ready-made picture whatever the name is,
// so there is no use offering it in the picture list.
export const isAlwaysPhoto = (emoji: string) => shopPhotoFor(emoji, '') !== null;

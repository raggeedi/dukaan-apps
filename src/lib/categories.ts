import { tWord } from '../i18n/i18n';

// The ready-made product groups, for any kind of shop. The `id` is what is
// saved on the product (in English); the label is shown in the phone's language.
// Old shops used Drinks, Food and Home, so those ids stay the same.
// The owner can add their own groups too (saved on the shop, see shopMoney.ts).
export const CATEGORIES = [
  { id: 'Food', emoji: '🍞' },
  { id: 'Drinks', emoji: '🥤' },
  { id: 'Grains & flour', emoji: '🌾' },
  { id: 'Fruit & vegetables', emoji: '🍅' },
  { id: 'Milk & eggs', emoji: '🥛' },
  { id: 'Snacks & sweets', emoji: '🍬' },
  { id: 'Home', emoji: '🧼', label: 'Home & cleaning' },
  { id: 'Beauty & body', emoji: '🧴' },
  { id: 'Clothes & shoes', emoji: '👕' },
  { id: 'Carpets & fabric', emoji: '🧶' },
  { id: 'Phone & airtime', emoji: '📱' },
  { id: 'Hardware', emoji: '🔨' },
  { id: 'Health', emoji: '💊' },
  { id: 'Other', emoji: '📦' },
];

// A meat shop's own groups (lib/meat.ts): in no other shop's list, so only their picture is here.
const MEAT_EMOJI: Record<string, string> = { Beef: '🐄', Goat: '🐐', Camel: '🐪', Chicken: '🐔', 'Fish & other': '🐟', Milk: '🥛' };

const byId = (id: string) => CATEGORIES.find((c) => c.id === id);

// "Carpets & fabric" → "Roog iyo maro" in Somali. Own categories show as typed.
export const categoryLabel = (id: string) => tWord(byId(id)?.label ?? id);
// The little picture beside a category (✨ for one the owner added).
export const categoryEmoji = (id: string) => byId(id)?.emoji ?? MEAT_EMOJI[id] ?? '✨';

import { db, shopId } from '../db/database';
import type { Text } from '../i18n/i18n';

// The kinds of cost a restaurant writes down: the ready-made ones below and
// the owner's own (camel meat, boda delivery, generator fuel ...).
// They live on the shop row (column `cost_types`, JSON text), like the
// receipt settings, so every owner phone of the shop gets the same list.
// Only the owner's phones get this column (see powersync/sync-config.yaml).
//
// A ready-made type is saved there only once the owner changes it (a monthly
// amount for Rent, or hidden); until then the default below is used.

export type CostUnit = 'kg' | 'sack' | 'litre' | 'piece' | '';

export type CostType = {
  id: string; // 'market', 'charcoal' ... for ready-made ones, a random id for the owner's own
  name: string; // English for ready-made ones (shown in the phone's language), as typed for the owner's own
  emoji: string;
  monthly: boolean; // paid every month (rent, staff pay): spread over each day
  unit: CostUnit; // what it is counted in, for "4 kg × 12,000"
  price: number | null; // usual price of one unit; for a monthly type, the amount each month
  seller: string; // usual seller, filled in on a new cost
  food: boolean; // part of the food cost: already in the dish costs on the Menu, so not taken off profit again
  hidden: boolean; // ready-made types can be hidden, not deleted
  builtin: boolean;
};

const ready = (id: string, name: Text, emoji: string, extra: Partial<CostType> = {}): CostType => ({
  id, name, emoji, monthly: false, unit: '', price: null, seller: '', food: false, hidden: false, builtin: true, ...extra,
});

export const READY_MADE: CostType[] = [
  ready('market', 'Market / food', '🥩', { food: true }),
  ready('charcoal', 'Gas / charcoal', '🔥'),
  ready('staff', 'Staff pay', '👥', { monthly: true }),
  ready('rent', 'Rent', '🏠', { monthly: true }),
  ready('power', 'Water / power', '💡', { monthly: true }),
  ready('other', 'Other', '📦'),
];

export const COST_UNITS: CostUnit[] = ['kg', 'sack', 'litre', 'piece', ''];

// Costs written down before cost types existed only have a note
// ("Gas / charcoal", "Market (vegetables, spices)"). Their type is guessed
// from it, so old days keep showing in the right place.
const OLD_NOTES: [RegExp, string][] = [
  [/^market|^suuq/i, 'market'],
  [/^gas|charcoal|^gaas|dhuxul/i, 'charcoal'],
  [/^staff pay|mushahar/i, 'staff'],
  [/^rent|^kirada/i, 'rent'],
  [/^water|power|^biyo|koronto/i, 'power'],
];
export function typeIdOf(type: string | null | undefined, note: string | null | undefined): string {
  if (type) return type;
  const old = OLD_NOTES.find(([pattern]) => pattern.test(note ?? ''));
  return old ? old[1] : 'other';
}

// The shop column → every type: ready-made first (with the owner's changes), then the owner's own.
export function readCostTypes(text: string | null | undefined): CostType[] {
  let saved: Partial<CostType>[] = [];
  try {
    const raw = text ? JSON.parse(text) : [];
    if (Array.isArray(raw)) saved = raw.filter((x) => x && typeof x === 'object' && typeof x.id === 'string');
  } catch {
    saved = [];
  }
  const clean = (base: CostType, s: Partial<CostType>): CostType => ({
    ...base,
    name: base.builtin ? base.name : typeof s.name === 'string' && s.name.trim() ? s.name.slice(0, 40) : base.name,
    emoji: typeof s.emoji === 'string' && s.emoji ? s.emoji : base.emoji,
    monthly: typeof s.monthly === 'boolean' ? s.monthly : base.monthly,
    unit: COST_UNITS.includes(s.unit as CostUnit) ? (s.unit as CostUnit) : base.unit,
    price: typeof s.price === 'number' && s.price > 0 ? Math.round(s.price) : s.price === null ? null : base.price,
    seller: typeof s.seller === 'string' ? s.seller.slice(0, 60) : base.seller,
    food: typeof s.food === 'boolean' ? s.food : base.food,
    hidden: typeof s.hidden === 'boolean' ? s.hidden : false,
  });
  const readyMade = READY_MADE.map((base) => {
    const s = saved.find((x) => x.id === base.id);
    return s ? clean(base, s) : base;
  });
  const own = saved
    .filter((s) => !READY_MADE.some((r) => r.id === s.id))
    .map((s) => clean(ready(s.id!, 'Other', '📦', { builtin: false }), s));
  return [...readyMade, ...own];
}

// What is saved: ready-made types only when changed, and every own type.
export function costTypesText(types: CostType[]): string {
  const changed = types.filter((ty) => {
    if (!ty.builtin) return true;
    const base = READY_MADE.find((r) => r.id === ty.id)!;
    return (['emoji', 'monthly', 'unit', 'price', 'seller', 'food', 'hidden'] as const).some((k) => ty[k] !== base[k]);
  });
  return JSON.stringify(
    changed.map((ty) => {
      const { builtin, name, ...rest } = ty;
      return builtin ? rest : { ...rest, name };
    }),
  );
}

// Changes the saved list. The list is read again inside the write, so a
// change made a moment ago (the screen not redrawn yet) is never lost.
export async function changeCostTypes(change: (types: CostType[]) => CostType[]) {
  await db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<{ cost_types: string | null }>('SELECT cost_types FROM shops ORDER BY id = ? DESC LIMIT 1', [shopId()]);
    await tx.execute('UPDATE shops SET cost_types = ?', [costTypesText(change(readCostTypes(row?.cost_types)))]);
  });
}

// A monthly type with an amount set is spread over each day (1/30 of it a
// day), so the day the rent is paid doesn't look like a loss. Its real
// payments are then not taken off again. A monthly type with no amount set
// is taken off on the day it is paid, like any other cost.
export const isSpread = (ty: CostType | undefined) => !!ty && ty.monthly && !ty.hidden && (ty.price ?? 0) > 0;
export const monthlyTotal = (types: CostType[]) => types.filter(isSpread).reduce((sum, ty) => sum + (ty.price ?? 0), 0);
export const DAYS_IN_MONTH = 30;

// How many days a report period covers: Today = 1, 7 days = 7, a picked day = 1.
// The period runs from `start` to `end` (or to the end of today).
// `first` is when the restaurant's first sale or cost was written: days before
// it don't count, so a restaurant that started 3 days ago carries 3 days of
// rent under "30 days", not a whole month. Nothing written yet: 0 days.
export function daysIn(start: string, end: string, first: string | null, now = new Date()): number {
  if (!first) return 0;
  const opened = new Date(first.replace(' ', 'T').replace(/Z$/, '') + 'Z');
  opened.setHours(0, 0, 0, 0);
  const from = new Date(Math.max(new Date(start.replace(' ', 'T') + 'Z').getTime(), opened.getTime()));
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  const endDate = end.startsWith('9999') ? midnight : new Date(end.replace(' ', 'T') + 'Z');
  return Math.max(0, Math.round((Math.min(endDate.getTime(), midnight.getTime()) - from.getTime()) / 86_400_000));
}

export const monthlyShare = (types: CostType[], days: number) => Math.round((monthlyTotal(types) * days) / DAYS_IN_MONTH);

// A new own type gets a random id (no clash with another phone's new type).
export const newTypeId = () => `own-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

import { db, shopId } from '../db/database';
import type { Text } from '../i18n/i18n';
import { parseDbTime } from '../lib/dates';

// What a restaurant (or a meat shop) spends money on. There are two kinds:
//   - daily costs: market, charcoal, water, transport ... bought as you go;
//   - monthly costs: rent, staff pay, power ... paid once a month.
// Each kind has ready-made names (below), and the owner can type their own
// with "＋ Other". Those are kept on the shop row (column `cost_types`,
// JSON text) so they show next time, on every owner phone of the shop.
// Only the owner's phones get this column (see powersync/sync-config.yaml).

export type CostType = {
  id: string; // 'market', 'rent' ... for ready-made ones, a random id for the owner's own
  name: string; // English for ready-made ones (shown in the phone's language), as typed for the owner's own
  emoji: string;
  monthly: boolean; // a monthly cost (rent, staff pay): shared over the days of its month
  price: number | null; // the usual amount, filled in when it is picked (an older version set this for monthly ones)
  hidden: boolean; // not offered in Add a cost any more (old costs keep it)
  builtin: boolean;
};

const ready = (id: string, name: Text, emoji: string, extra: Partial<CostType> = {}): CostType => ({
  id, name, emoji, monthly: false, price: null, hidden: false, builtin: true, ...extra,
});

// The animals a meat shop buys. Only a meat shop is offered these, and it isn't
// offered the restaurant's own (see offeredTypes).
const MEAT: CostType[] = [
  ready('goat', 'Goat', '🐐'),
  ready('beef', 'Beef', '🐄'),
  ready('camel', 'Camel', '🐪'),
];
// Chicken, fish and milk have a buying price, so they are not a cost too: that
// would take them off the profit twice. (Offered for one day in December 2026;
// a cost written then keeps its name.)
const HAS_BUYING_PRICE: CostType[] = [
  ready('chicken', 'Chicken', '🐔', { hidden: true }),
  ready('fish', 'Fish', '🐟', { hidden: true }),
  ready('milk', 'Milk', '🥛', { hidden: true }),
];
const RESTAURANT_ONLY = ['market', 'charcoal', 'water'];
export const hasBuyingPrice = (id: string | null | undefined) => HAS_BUYING_PRICE.some((ty) => ty.id === id);
export const isMeatCost = (id: string | null | undefined) => MEAT.some((ty) => ty.id === id);
export const offeredTypes = (types: CostType[], meatShop: boolean) =>
  types.filter((ty) => !hasBuyingPrice(ty.id) && (meatShop ? !RESTAURANT_ONLY.includes(ty.id) : !isMeatCost(ty.id)));

export const READY_MADE: CostType[] = [
  ...MEAT,
  ...HAS_BUYING_PRICE,
  ready('market', 'Market / food', '🥩'),
  ready('charcoal', 'Gas / charcoal', '🔥'),
  ready('water', 'Water', '💧'),
  ready('transport', 'Transport', '🛵'),
  ready('rent', 'Rent', '🏠', { monthly: true }),
  ready('staff', 'Staff pay', '👥', { monthly: true }),
  ready('power', 'Water / power', '💡', { monthly: true }),
  // Costs written as "Other" before own names existed. Not offered any more:
  // "＋ Other" now asks for a name.
  ready('other', 'Other', '📦', { hidden: true }),
];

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
// Settings saved by an older version (unit, seller, food ...) are ignored.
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
    monthly: base.builtin ? base.monthly : typeof s.monthly === 'boolean' ? s.monthly : base.monthly,
    price: typeof s.price === 'number' && s.price > 0 ? Math.round(s.price) : s.price === null ? null : base.price,
    hidden: typeof s.hidden === 'boolean' ? s.hidden : base.hidden,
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
    return (['emoji', 'price', 'hidden'] as const).some((k) => ty[k] !== base[k]);
  });
  return JSON.stringify(
    changed.map((ty) => {
      const { builtin, name, monthly, ...rest } = ty;
      return builtin ? rest : { ...rest, name, monthly };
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

// The type the owner typed with "＋ Other": the one with that name if it is
// there already (same kind), else a new one. Not saved yet: see changeCostTypes.
export function typeNamed(types: CostType[], name: string, monthly: boolean, shownName: (ty: CostType) => string): CostType {
  const wanted = name.trim().slice(0, 40);
  const found = types.find((ty) => ty.monthly === monthly && shownName(ty).toLowerCase() === wanted.toLowerCase());
  // ("Other" itself stays out of the chips: there is a "＋ Other" already.)
  if (found) return found.id === 'other' ? found : { ...found, hidden: false };
  return { id: newTypeId(wanted, monthly), name: wanted, emoji: ownEmoji(monthly), monthly, price: null, hidden: false, builtin: false };
}

// A new own type gets a random id (no clash with another phone's new type),
// with its kind and name in it: "own-m-mc1x2ab3-Guard". The list of names is
// one text on the shop row, so when two owner phones each add a name with no
// internet, one list replaces the other. The cost then still knows that it is
// Guard and monthly, and doesn't turn into "Other", a daily cost.
export const newTypeId = (name: string, monthly: boolean) =>
  `own-${monthly ? 'm' : 'd'}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}-${name}`;
export function typeFromId(id: string | null | undefined): CostType | undefined {
  const [, kind, name] = /^own-([md])-[a-z0-9]+-(.+)$/s.exec(id ?? '') ?? [];
  if (!name) return undefined;
  const monthly = kind === 'm';
  return { id: id!, name, emoji: ownEmoji(monthly), monthly, price: null, hidden: false, builtin: false };
}
const ownEmoji = (monthly: boolean) => (monthly ? '🧾' : '📦');
// The type with this id, also when it is missing from this phone's list.
export const findType = (types: CostType[], id: string | null | undefined) => types.find((ty) => ty.id === id) ?? typeFromId(id);

// ---------- Monthly costs: each day's share ----------

const monthKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}`;
export const daysInMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
export const monthStart = (d: Date, plusMonths = 0) => new Date(d.getFullYear(), d.getMonth() + plusMonths, 1);

// Every day (phone time, at midnight) from `from` up to, not including, `to`.
export function daysBetween(from: Date, to: Date): Date[] {
  const days: Date[] = [];
  const day = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  while (day < to) {
    days.push(new Date(day));
    day.setDate(day.getDate() + 1);
  }
  return days;
}

// The monthly costs of a month are shared over its days: rent of 900,000 in
// a 30-day month is 30,000 a day. So the day the rent is paid doesn't look
// like a loss, and every day carries its part. `paid` are the monthly costs
// (each in the month it was written in); `days` the days of the period.
export function monthlyShare(paid: { amount: number; created_at: string }[], days: Date[]): number {
  const totals = new Map<string, number>();
  for (const p of paid) {
    const key = monthKey(parseDbTime(p.created_at));
    totals.set(key, (totals.get(key) ?? 0) + p.amount);
  }
  const share = days.reduce((sum, day) => sum + (totals.get(monthKey(day)) ?? 0) / daysInMonth(day), 0);
  return Math.round(share);
}

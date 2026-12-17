// Every way a buyer can pay, in any country. A shop only shows the ones it
// switched on in More → Money and payments (its country switches on the
// usual ones, see lib/countries.ts). To add one, add a line here.
// `color` is the border of the button when it is picked, and the bar in Report.
export const ALL_PAYMENT_METHODS = [
  { id: 'cash', label: 'Cash', icon: '💵', color: '#047857' },
  { id: 'momo', label: 'MTN MoMo', icon: '📱', color: '#e2b007' },
  { id: 'airtel', label: 'Airtel Money', icon: '📲', color: '#e11d48' },
  { id: 'mpesa', label: 'M-Pesa', icon: '📱', color: '#16a34a' },
  { id: 'evc', label: 'EVC Plus', icon: '📱', color: '#0284c7' },
  { id: 'zaad', label: 'Zaad', icon: '📱', color: '#0d9488' },
  { id: 'edahab', label: 'eDahab', icon: '📲', color: '#ca8a04' },
  { id: 'telebirr', label: 'telebirr', icon: '📱', color: '#2563eb' },
  { id: 'salaam', label: 'Salaam Bank', icon: '🏦', color: '#15803d' },
  { id: 'premier', label: 'Premier Bank', icon: '🏛️', color: '#1e3a8a' },
  { id: 'amal', label: 'Amal Bank', icon: '🏦', color: '#7c3aed' },
  { id: 'card', label: 'Bank card', icon: '💳', color: '#475569' },
] as const;

export type PaymentInfo = (typeof ALL_PAYMENT_METHODS)[number];
// "cash" | "momo" | "evc" ..., made from the list above.
export type PaymentMethod = PaymentInfo['id'];

// Old shops saved nothing: they take what the app always had.
const OLD_DEFAULT: PaymentMethod[] = ['cash', 'airtel', 'momo'];
let enabled: PaymentMethod[] = OLD_DEFAULT;

// Set by App.tsx from the shop row (a list of ids, saved as JSON text).
export function setEnabledMethods(ids: string[] | null) {
  const known = (ids ?? []).filter((id): id is PaymentMethod => ALL_PAYMENT_METHODS.some((m) => m.id === id));
  enabled = known.length ? known : OLD_DEFAULT;
  if (!enabled.includes('cash')) enabled = ['cash', ...enabled]; // cash is always there
}

// The ways to pay this shop takes, in the order of the list above.
export const payMethods = (): readonly PaymentInfo[] => ALL_PAYMENT_METHODS.filter((m) => enabled.includes(m.id));

// One method by id (also an old one the shop switched off since).
export const methodInfo = (id: string | null | undefined) => ALL_PAYMENT_METHODS.find((m) => m.id === id);

// For reports: the ways this shop takes, plus any old way that still has
// money in the period (e.g. a way switched off last week).
export const methodsForReport = (usedIds: (string | null)[]) =>
  ALL_PAYMENT_METHODS.filter((m) => enabled.includes(m.id) || usedIds.includes(m.id));

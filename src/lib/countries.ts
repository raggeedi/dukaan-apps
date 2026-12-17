import type { PaymentMethod } from './payments';

// Where a shop is. Picking the country (when making the shop, or in
// More → Money and payments) fills in its money and its usual ways to pay.
// The owner can still change each of them after.
//   currency: the main money: prices, totals and reports are in it
//   extras:   other money also taken at the counter, at today's rate
//   methods:  the ways to pay switched on
//   phone:    the country's calling code, for WhatsApp links
export type Country = {
  id: string;
  name: string;
  currency: string;
  extras: string[];
  methods: PaymentMethod[];
  phone: string;
};

export const COUNTRIES: Country[] = [
  { id: 'UG', name: 'Uganda', currency: 'UGX', extras: [], methods: ['cash', 'momo', 'airtel'], phone: '256' },
  { id: 'KE', name: 'Kenya', currency: 'KES', extras: [], methods: ['cash', 'mpesa', 'airtel'], phone: '254' },
  { id: 'TZ', name: 'Tanzania', currency: 'TZS', extras: [], methods: ['cash', 'mpesa', 'airtel'], phone: '255' },
  { id: 'RW', name: 'Rwanda', currency: 'RWF', extras: [], methods: ['cash', 'momo', 'airtel'], phone: '250' },
  { id: 'SO', name: 'Somalia', currency: 'USD', extras: ['SOS'], methods: ['cash', 'evc', 'edahab', 'salaam', 'premier', 'amal'], phone: '252' },
  { id: 'SL', name: 'Somaliland', currency: 'USD', extras: ['SLSH'], methods: ['cash', 'zaad', 'edahab', 'salaam', 'premier', 'amal'], phone: '252' },
  { id: 'ET', name: 'Ethiopia', currency: 'ETB', extras: [], methods: ['cash', 'telebirr', 'card'], phone: '251' },
  { id: 'BD', name: 'Bangladesh', currency: 'BDT', extras: [], methods: ['cash', 'card'], phone: '880' },
];

// "Other country": the owner chooses the money and ways to pay.
export const OTHER = 'OTHER';

export const countryById = (id: string | null | undefined) => COUNTRIES.find((c) => c.id === id);

// Old shops saved no country: guess it from the money (UGX → Uganda).
export const countryOfShop = (shop: { country?: string | null; currency?: string | null } | undefined) =>
  shop?.country || COUNTRIES.find((c) => c.currency === shop?.currency && c.extras.length === 0)?.id || 'UG';

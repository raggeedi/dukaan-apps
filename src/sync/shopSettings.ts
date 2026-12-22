// The shop row's columns a phone sends up (see uploadData in connector.ts). A
// new column of `shops` in src/db/schema.ts must be added here too: a column
// that is left out never goes online, and the next sync then empties it on
// the phone. (supabase/tests/sync.test.ts checks that none is forgotten.)
export const SHOP_SETTINGS = [
  'name', 'currency', 'business_type', 'country', 'extra_currencies', 'rates', 'pay_methods', 'categories', 'receipt', 'cost_types',
];

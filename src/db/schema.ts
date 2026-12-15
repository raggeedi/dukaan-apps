import { Schema, Table, column } from '@powersync/web';

// This describes the tables in the phone's local SQLite database.
// It must match the columns of the same table in Supabase
// (see supabase/migrations/), so PowerSync can copy rows between them.
//
// Note: you never write an `id` column here. PowerSync adds one to every
// table automatically, as a text UUID made on the phone.

const products = new Table({
  shop_id: column.text,
  name: column.text,
  barcode: column.text,
  // Price in whole money units (e.g. 500 means UGX 500).
  price: column.integer,
  category: column.text,
  emoji: column.text,
  // Show a "low stock" warning when stock falls to this number.
  low_stock_at: column.integer,
  created_at: column.text,
});

export const AppSchema = new Schema({ products });

// A TypeScript type for one product row, made from the table above.
// Use it anywhere you handle a product, so the editor can catch typos.
export type Product = (typeof AppSchema)['types']['products'];

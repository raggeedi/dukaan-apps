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

// Every change to how many of a product the shop has. A row is never
// edited or deleted: to correct a mistake you add another row.
// "Stock on hand" is simply the sum of qty_change for a product, so two
// phones that both sold offline just add their rows together.
const stock_moves = new Table(
  {
    shop_id: column.text,
    product_id: column.text,
    // +10 when 10 arrive, -2 when 2 are sold, +/- for a count correction.
    qty_change: column.integer,
    // 'restock', 'sale' or 'adjust' (a correction after counting the shelf).
    reason: column.text,
    created_at: column.text,
  },
  // An index makes "find all moves for this product" fast.
  { indexes: { product: ['product_id'] } },
);

export const AppSchema = new Schema({ products, stock_moves });

// A TypeScript type for one product row, made from the table above.
// Use it anywhere you handle a product, so the editor can catch typos.
export type Product = (typeof AppSchema)['types']['products'];
export type StockMove = (typeof AppSchema)['types']['stock_moves'];

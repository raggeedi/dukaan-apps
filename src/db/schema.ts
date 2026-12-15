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

// People who buy from the shop often (clients). A walk-in buyer is not
// saved: their sale simply has no customer_id.
const customers = new Table({
  shop_id: column.text,
  name: column.text,
  phone: column.text,
  created_at: column.text,
});

// One row per finished sale (a receipt). Never edited.
const sales = new Table(
  {
    shop_id: column.text,
    // Empty for a walk-in buyer, otherwise the client's id.
    customer_id: column.text,
    total: column.integer,
    // 'cash', 'airtel' (Airtel Money) or 'momo' (MTN MoMo).
    paid_by: column.text,
    // For cash only: what the buyer handed over, and the change given back.
    cash_given: column.integer,
    change_given: column.integer,
    // The part of the total the client did not pay now (0 if paid in full).
    // It is also written to credit_entries, so it shows in their lend book.
    on_credit: column.integer,
    created_at: column.text,
  },
  { indexes: { customer: ['customer_id'] } },
);

// The lines of a sale: which product, how many, and the price at that moment
// (so a later price change does not rewrite old receipts).
const sale_items = new Table(
  {
    shop_id: column.text,
    sale_id: column.text,
    product_id: column.text,
    qty: column.integer,
    unit_price: column.integer,
  },
  { indexes: { sale: ['sale_id'] } },
);

// The lend book: every change to what a client owes. Never edited.
// A client's balance is simply the sum of their amounts.
const credit_entries = new Table(
  {
    shop_id: column.text,
    customer_id: column.text,
    // +3500 = the client now owes 3,500 more. -2000 = they paid back 2,000.
    amount: column.integer,
    // The sale that created the debt (empty for a repayment).
    sale_id: column.text,
    // How a repayment was made: 'cash', 'airtel' or 'momo' (empty for debt).
    paid_by: column.text,
    created_at: column.text,
  },
  { indexes: { customer: ['customer_id'] } },
);

export const AppSchema = new Schema({ products, stock_moves, customers, sales, sale_items, credit_entries });

// A TypeScript type for one product row, made from the table above.
// Use it anywhere you handle a product, so the editor can catch typos.
export type Product = (typeof AppSchema)['types']['products'];
export type StockMove = (typeof AppSchema)['types']['stock_moves'];
export type Customer = (typeof AppSchema)['types']['customers'];
export type CreditEntry = (typeof AppSchema)['types']['credit_entries'];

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
  // Selling price in whole money units (e.g. 500 means UGX 500).
  // For a product sold by weight it is the price of 1 kg.
  price: column.integer,
  // 'piece' (bread, soap), 'kg' (maize, rice by weight), 'metre' (cloth)
  // 'yard' (carpet off the roll) or 'litre' (milk). Empty for old products: by the piece.
  unit: column.text,
  // Buying price: what the shop pays for one. Optional, used for profit.
  cost_price: column.integer,
  category: column.text,
  // The little picture on the Sell screen: an emoji...
  emoji: column.text,
  // ...or a real photo of the item, a small JPEG as a data: URL. Wins over the emoji.
  photo: column.text,
  // Show a "low stock" warning when stock falls to this number (kg for kg products).
  low_stock_at: column.real,
  // Restaurant menu: the day ('YYYY-MM-DD', phone time) a dish was switched
  // off because it ran out. It shows again by itself the next day.
  sold_out_on: column.text,
  // Set when the owner deletes the product. The row stays so old sales and
  // reports keep its name, but it no longer shows anywhere to sell or stock.
  archived_at: column.text,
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
    // For kg products this is kg and can be a fraction: -0.5 = half a kg sold.
    qty_change: column.real,
    // 'restock', 'sale' or 'adjust' (a correction after counting the shelf).
    reason: column.text,
    // Who made this change (staff id). Empty for old rows.
    staff_id: column.text,
    created_at: column.text,
  },
  // An index makes "find all moves for this product" fast. With the quantity in
  // it too, what is in stock is added up from the index alone: after a year
  // of sales Sell and Stock would otherwise wait for every move to be read.
  { indexes: { product_qty: ['product_id', 'qty_change'] } },
);

// People who buy from the shop often (clients). A walk-in buyer is not
// saved: their sale simply has no customer_id.
const customers = new Table({
  shop_id: column.text,
  name: column.text,
  phone: column.text,
  // The same person was added twice: the client this one was joined into (see
  // joinClients). Its row stays, hidden: lists of clients leave it out.
  joined_to: column.text,
  created_at: column.text,
});

// One row per finished sale (a receipt). Never edited or deleted.
// A cancelled sale (or items brought back) is a second row that takes it back:
// total, book_change and its items are below zero and returns_sale_id points
// at the sale. So every sum of sales, money, profit and stock is right by
// itself, on the day it was taken back. See src/sales/saveReturn.ts.
const sales = new Table(
  {
    shop_id: column.text,
    // Empty for a walk-in buyer, otherwise the client's id.
    customer_id: column.text,
    // Amounts are whole numbers in the shop's smallest money unit:
    // 5500 = UGX 5,500, and 650 = $6.50 in a dollar shop (see lib/money.ts).
    total: column.integer,
    // How they paid: 'cash', 'momo', 'evc', 'salaam' ... (see lib/payments.ts).
    paid_by: column.text,
    // Paid in other money than the shop's (e.g. Somaliland shillings in a
    // dollar shop): which money, how much of it, and the rate that day
    // ("$1 = 8,500"). Empty when paid in the shop's own money. Every other
    // amount of the sale is still in the shop's money.
    paid_currency: column.text,
    paid_amount: column.integer,
    paid_rate: column.real,
    // What the buyer handed over in cash, and the change given back. For phone
    // money cash_given is the part that came when a client paid only part
    // (empty = the whole bill came). What really came in is total - book_change.
    cash_given: column.integer,
    // Paid partly by mobile money and the rest in cash: how ('momo', 'zaad'
    // ...) and how much of the shop's money. paid_by is then 'cash', and
    // cash_given only the cash. Empty when paid one way.
    mobile_by: column.text,
    mobile_amount: column.integer,
    change_given: column.integer,
    // How this sale changed the client's book (also saved in credit_entries):
    // +4500 = they paid 4,500 less (you demand it), -2000 = they paid 2,000
    // extra and left it (they demand it from you), 0 = paid exactly.
    book_change: column.integer,
    // Who made the sale (staff id). Empty for old sales.
    // On a row that takes a sale back: who made that sale.
    staff_id: column.text,
    // Only on a row that takes a sale back: which sale, why ('mistake',
    // 'returned' or 'broken'), 1 when nothing of it is left, and who did it.
    returns_sale_id: column.text,
    return_reason: column.text,
    return_all: column.integer,
    returned_by: column.text,
    // A cashier asked the owner to cancel this sale: when, why and who. The
    // answer is 'yes' or 'no', empty while the owner has not looked yet.
    cancel_asked_at: column.text,
    cancel_note: column.text,
    cancel_asked_by: column.text,
    cancel_answer: column.text,
    created_at: column.text,
  },
  // (created: the Report and today's sales, see createdSince in lib/dates.ts.
  // asked: the sales a cashier asked to cancel, on top of the Report.)
  { indexes: { customer: ['customer_id'], returns: ['returns_sale_id'], created: ['created_at'], asked: ['cancel_asked_at'] } },
);

// The lines of a sale: which product, how many, and the price at that moment
// (so a later price change does not rewrite old receipts).
const sale_items = new Table(
  {
    shop_id: column.text,
    sale_id: column.text,
    product_id: column.text,
    // How many, or how many kg (0.5) for a kg product. Below zero: brought back.
    qty: column.real,
    // Price of one piece, or of 1 kg.
    unit_price: column.integer,
    // The buying price at the moment of sale (empty if unknown), for profit.
    unit_cost: column.integer,
  },
  { indexes: { sale: ['sale_id'] } },
);

// The credit book: every change between the shop and a client. Never edited.
// A client's balance is the sum of their amounts:
//   above 0 = you demand that much from the client,
//   below 0 = the client demands that much from you.
const credit_entries = new Table(
  {
    shop_id: column.text,
    customer_id: column.text,
    // +3500 = you now demand 3,500 more from the client.
    // -2000 = the client paid 2,000 (back, or extra they left with you).
    amount: column.integer,
    // The sale this came from (empty for a payment made on the Credit tab).
    sale_id: column.text,
    // How a Credit-tab payment was made: 'cash', 'momo', 'evc' ... (lib/payments.ts).
    // Or a word for an entry that is no payment: 'olddebt' ... (sales/saleMoney.ts).
    paid_by: column.text,
    // Who wrote it (staff id). Empty for old entries.
    staff_id: column.text,
    created_at: column.text,
  },
  // (sale: the Report looks up the credit of every sale.)
  { indexes: { customer: ['customer_id'], sale: ['sale_id'], created: ['created_at'] } },
);

// The shop itself: its name and money. There is one row for now.
const shops = new Table({
  name: column.text,
  // The main money: 'UGX', 'USD', 'SOS' ... (see lib/money.ts).
  currency: column.text,
  // Where the shop is: 'UG', 'SO', 'SL' ... or 'OTHER' (see lib/countries.ts).
  country: column.text,
  // Other money also taken at the counter, as JSON: '["SLSH"]'.
  extra_currencies: column.text,
  // Today's rates, "how many for $1", as JSON: '{"SLSH": 8500}'.
  rates: column.text,
  // The ways to pay switched on, as JSON: '["cash","evc","edahab"]'.
  pay_methods: column.text,
  // Categories the owner added, as JSON: '["Bakhuur"]'.
  categories: column.text,
  // Receipts (More → Receipts), as JSON: '{"on":true,"printer":true,...}'.
  // Empty for old rows: receipts off. See src/receipts/receiptSettings.ts.
  receipt: column.text,
  // Restaurant cost types (the owner's own, and changes to the ready-made
  // ones), as JSON. Owner phones only. See src/costs/costTypes.ts.
  cost_types: column.text,
  // 'shop' (Sell, Stock, Credit) or 'restaurant' (Sell, Credit, Menu).
  // Empty for old rows, which are shops.
  business_type: column.text,
  created_at: column.text,
});

// The people who use the app in this shop, each with an optional PIN.
// 'owner' sees everything. 'cashier' can sell but can't see profit or settings.
const staff = new Table({
  shop_id: column.text,
  name: column.text,
  role: column.text,
  // Never the PIN itself: a scrambled version of it (see src/lib/pin.ts).
  pin_hash: column.text,
  // A worker's email: with it they can log in on their own phone (online shops).
  email: column.text,
  // Their login, filled in online when they first log in.
  user_id: column.text,
  // Set when the owner removes the worker: they leave every list and lose
  // their login, but their name stays on the sales they made.
  removed_at: column.text,
  created_at: column.text,
});

// ---------- Restaurant mode ----------
// The restaurant's tables ("1", "2", "Family"), in the order they show.
const restaurant_tables = new Table({
  shop_id: column.text,
  name: column.text,
  sort: column.integer,
  created_at: column.text,
});

// An open order: the customer pays later, when the food has come. Paying the
// bill saves a normal sale (sale_id) and closes the order.
const orders = new Table(
  {
    shop_id: column.text,
    number: column.integer, // "#14", counted per day
    kind: column.text, // 'table', 'takeaway' or 'delivery'
    label: column.text, // who it is for: a table number ("4") or a few words ("blue shirt")
    table_id: column.text,
    customer_id: column.text,
    customer_name: column.text,
    phone: column.text,
    address: column.text, // delivery only
    rider: column.text, // delivery only: the boda rider
    delivery_fee: column.integer,
    status: column.text, // 'open', 'paid' or 'cancelled'
    cancel_note: column.text, // why the whole order was cancelled ("waited too long")
    bill_asked_at: column.text,
    out_at: column.text, // the delivery left with the rider
    sale_id: column.text,
    staff_id: column.text,
    created_at: column.text,
    closed_at: column.text,
  },
  { indexes: { status: ['status'] } },
);

// The dishes of an order. A dish taken off before paying is kept, crossed
// out: removed_at, removed_reason ('changed', 'left', 'mistake' or 'cooked')
// and removed_by (staff id), so the owner sees it on the Report.
const order_items = new Table(
  {
    shop_id: column.text,
    order_id: column.text,
    product_id: column.text,
    qty: column.real, // pieces, or ¼, ½, ¾ plate
    unit_price: column.integer,
    note: column.text,
    sent_at: column.text,
    ready_at: column.text,
    served_at: column.text,
    removed_at: column.text,
    removed_reason: column.text,
    removed_by: column.text,
    staff_id: column.text,
    created_at: column.text,
  },
  { indexes: { order: ['order_id'] } },
);

// Restaurant costs (market, charcoal, rent, staff pay ...), for the profit.
// See src/costs/. Only the owner writes and sees them; a worker's own phone
// gets just the amount and time of costs paid in cash, for "Cash in hand".
const expenses = new Table({
  shop_id: column.text,
  // The type of cost: 'market', 'charcoal', 'rent' ... or one of the owner's
  // own types (shops.cost_types). Empty for old rows: guessed from the note.
  type: column.text,
  amount: column.integer,
  // "4 kg × 12,000": how much and the price of one (both optional).
  qty: column.real,
  unit_price: column.integer,
  paid_to: column.text, // who was paid: "Xaliimo · meat stall"
  note: column.text,
  // 'cash', 'mtn' ... (where the money came from) or 'owed' (not paid yet).
  paid_by: column.text,
  // When a cost that was 'owed' got paid: the money left the drawer then, not
  // on the day of the cost. Empty when it was paid on the day itself.
  paid_at: column.text,
  photo: column.text, // the receipt, a small JPEG as a data: URL
  staff_id: column.text,
  created_at: column.text,
});

// Barcode names shared by all shops, for the New product form. Only on the
// phone (localOnly): it is a copy of the online list and never goes up.
// id = the barcode with 14 digits. See src/lib/barcodeNames.ts.
const barcode_names = new Table({ name: column.text, changed_at: column.text }, { localOnly: true });

export const AppSchema = new Schema({
  products,
  stock_moves,
  customers,
  sales,
  sale_items,
  credit_entries,
  shops,
  staff,
  restaurant_tables,
  orders,
  order_items,
  expenses,
  barcode_names,
});

// A TypeScript type for one product row, made from the table above.
// Use it anywhere you handle a product, so the editor can catch typos.
export type Product = (typeof AppSchema)['types']['products'];
export type StockMove = (typeof AppSchema)['types']['stock_moves'];
export type Customer = (typeof AppSchema)['types']['customers'];
export type CreditEntry = (typeof AppSchema)['types']['credit_entries'];
export type Shop = (typeof AppSchema)['types']['shops'];
export type Staff = (typeof AppSchema)['types']['staff'];
export type RestaurantTable = (typeof AppSchema)['types']['restaurant_tables'];
export type Order = (typeof AppSchema)['types']['orders'];
export type OrderItem = (typeof AppSchema)['types']['order_items'];

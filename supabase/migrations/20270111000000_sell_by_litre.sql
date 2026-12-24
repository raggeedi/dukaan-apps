-- Sell by the litre (fresh milk in a meat shop).
-- Run it after the other migrations, the same way (SQL editor → paste → Run).
-- Run it BEFORE the new app version goes live: without it, a product sold by
-- the litre can't go online. Safe to run again. PowerSync needs no change.
-- It only allows one more word in products.unit; no product changes.

alter table public.products drop constraint if exists products_unit_check;
alter table public.products add constraint products_unit_check check (unit in ('piece', 'kg', 'metre', 'yard', 'litre'));

-- Products sold by weight (kg): maize, rice, beans, sold as 0.25 kg, 0.5 kg ...
-- Run it after the other migrations, the same way (SQL editor → paste → Run).
--
-- 1. Each product says how it is sold: 'piece' (as before) or 'kg'.
--    For a kg product, price and cost_price are for 1 kg.
alter table public.products
  add column unit text not null default 'piece' check (unit in ('piece', 'kg'));

-- 2. Quantities can now be fractions (0.5 kg). numeric(12, 4) keeps them
--    exact to 4 decimals (0.3333 kg), so stock adds up the same on every phone.
--    The product_stock view reads qty_change, so it is made again around the change.
drop view if exists public.product_stock;

alter table public.stock_moves alter column qty_change type numeric(12, 4);
alter table public.sale_items alter column qty type numeric(12, 4);
alter table public.products alter column low_stock_at type numeric(12, 4);

create view public.product_stock with (security_invoker = true) as
  select p.id as product_id, p.shop_id, coalesce(sum(m.qty_change), 0) as on_hand
  from public.products p
  left join public.stock_moves m on m.product_id = p.id
  group by p.id;

-- 3. Workers may read the new column too (they read products column by column,
--    so they never see buying prices).
grant select (unit) on public.products to authenticated;
-- The view is new, so give it the same rights the old one had.
grant select on public.product_stock to authenticated, powersync_role;

-- Edit products (photo, delete), metre and yard, countries, other money and
-- more ways to pay. Run it after the other migrations, the same way
-- (SQL editor → paste → Run). Run it BEFORE the new app version goes live:
-- the new app sends these columns, and without them its changes can't go up.

-- 1. Products: sold by metre or yard too, a real photo, and "deleted" products.
--    A deleted product keeps its row (old sales still show its name); it just
--    gets archived_at and no longer shows to sell or in stock.
alter table public.products drop constraint if exists products_unit_check;
alter table public.products add constraint products_unit_check check (unit in ('piece', 'kg', 'metre', 'yard'));
alter table public.products add column if not exists photo text;
alter table public.products add column if not exists archived_at text;
-- A photo is a small JPEG (about 10 KB) as a data: URL. Refuse anything huge.
alter table public.products add constraint products_photo_small check (photo is null or length(photo) < 200000);
-- Workers read products column by column (never buying prices): add the new ones.
grant select (photo, archived_at) on public.products to authenticated;

-- 2. Shops: where the shop is, other money taken at today's rate, and the
--    ways to pay switched on. The lists are JSON text, e.g. '["SLSH"]'.
alter table public.shops add column if not exists country text;
alter table public.shops add column if not exists extra_currencies text;
alter table public.shops add column if not exists rates text;
alter table public.shops add column if not exists pay_methods text;
alter table public.shops add column if not exists categories text;

-- 3. Sales paid in other money: which money, how much of it, and the rate.
--    Every other amount of the sale stays in the shop's own money.
alter table public.sales add column if not exists paid_currency text;
alter table public.sales add column if not exists paid_amount integer;
alter table public.sales add column if not exists paid_rate numeric;

-- 4. More ways to pay than cash, Airtel and MTN (EVC Plus, Zaad, eDahab, banks ...).
--    The app keeps the list (src/lib/payments.ts), so any short word is allowed.
alter table public.sales drop constraint if exists sales_paid_by_check;
alter table public.sales add constraint sales_paid_by_check check (paid_by ~ '^[a-z]{2,20}$');
alter table public.credit_entries drop constraint if exists credit_entries_paid_by_check;
alter table public.credit_entries add constraint credit_entries_paid_by_check check (paid_by is null or paid_by ~ '^[a-z]{2,20}$');

-- 5. Dollar shops now count in cents ($6.50 is saved as 650), so a price can
--    have cents. Shops that were already in dollars counted whole dollars:
--    their amounts are multiplied by 100 once, so nothing changes on screen.
do $$
declare usd uuid[];
begin
  select coalesce(array_agg(id), '{}') into usd from public.shops where currency = 'USD';
  if array_length(usd, 1) is null then return; end if;
  update public.products set price = price * 100, cost_price = cost_price * 100 where shop_id = any(usd);
  update public.sales set total = total * 100, cash_given = cash_given * 100,
    change_given = change_given * 100, book_change = book_change * 100 where shop_id = any(usd);
  update public.sale_items set unit_price = unit_price * 100, unit_cost = unit_cost * 100 where shop_id = any(usd);
  update public.credit_entries set amount = amount * 100 where shop_id = any(usd);
  update public.expenses set amount = amount * 100 where shop_id = any(usd);
  update public.orders set delivery_fee = delivery_fee * 100 where shop_id = any(usd);
  update public.order_items set unit_price = unit_price * 100 where shop_id = any(usd);
end $$;

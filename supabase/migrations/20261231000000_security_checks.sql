-- Security checks found while testing the rules with an owner, a cashier and
-- a second shop. Run it after the other migrations, the same way
-- (SQL editor → paste → Run). The app needs no change for it: it never does
-- the things refused here, only a tampered phone or a direct API call could.

-- 1. Only the owner changes prices and buying prices.
--    Cashiers may still edit a product in other ways the app uses (e.g. the
--    restaurant's "sold out today" switch), but a cashier's login could set
--    the price of anything to 1 straight through the API.
create function public.only_owner_sets_prices()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null
     and not public.is_shop_owner(old.shop_id)
     and (new.price is distinct from old.price or new.cost_price is distinct from old.cost_price) then
    raise exception 'Only the owner can change prices' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger products_only_owner_sets_prices
  before update on public.products
  for each row execute function public.only_owner_sets_prices();

-- 2. A row may only point at products, clients and sales of its own shop.
--    Before, another shop could write a sale line pointing at this shop's
--    product, and fill_unit_cost() then copied this shop's buying price into
--    the other shop's row, which their phones download.
create function public.refs_same_shop()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  n jsonb := to_jsonb(new);
  bad boolean := false;
begin
  if n ? 'product_id' and n->>'product_id' is not null then
    bad := bad or not exists (select 1 from products where id = (n->>'product_id')::uuid and shop_id = new.shop_id);
  end if;
  if n ? 'customer_id' and n->>'customer_id' is not null then
    bad := bad or not exists (select 1 from customers where id = (n->>'customer_id')::uuid and shop_id = new.shop_id);
  end if;
  if n ? 'sale_id' and n->>'sale_id' is not null then
    bad := bad or not exists (select 1 from sales where id = (n->>'sale_id')::uuid and shop_id = new.shop_id);
  end if;
  if n ? 'order_id' and n->>'order_id' is not null then
    bad := bad or not exists (select 1 from orders where id = (n->>'order_id')::uuid and shop_id = new.shop_id);
  end if;
  if bad then
    raise exception 'This row points at another shop''s data' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger stock_moves_refs_same_shop before insert or update on public.stock_moves
  for each row execute function public.refs_same_shop();
create trigger sales_refs_same_shop before insert or update on public.sales
  for each row execute function public.refs_same_shop();
create trigger sale_items_refs_same_shop before insert or update on public.sale_items
  for each row execute function public.refs_same_shop();
create trigger credit_entries_refs_same_shop before insert or update on public.credit_entries
  for each row execute function public.refs_same_shop();
create trigger orders_refs_same_shop before insert or update on public.orders
  for each row execute function public.refs_same_shop();
create trigger order_items_refs_same_shop before insert or update on public.order_items
  for each row execute function public.refs_same_shop();

-- 3. The buying price copied into a sale line comes from the same shop only
--    (the check above already refuses other shops' products; this keeps it
--    safe even if that trigger is ever dropped).
create or replace function public.fill_unit_cost()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.unit_cost is null then
    select cost_price into new.unit_cost from products where id = new.product_id and shop_id = new.shop_id;
  end if;
  return new;
end;
$$;

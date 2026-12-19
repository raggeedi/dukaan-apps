-- Second security check (19 December 2026). Run it after the other
-- migrations, the same way (SQL editor → paste → Run). The app needs no change
-- for it: it never does what is refused here, only a tampered phone or a
-- direct API call with a worker's or owner's login could.

-- 1. Nobody changes who owns a shop.
--    The owner may rename the shop and change its money, but a direct API call
--    could also set owner_id to another person's login. That person then saw
--    the shop in their list, and the admin page showed the wrong owner email.
create or replace function public.shop_owner_stays()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and new.owner_id is distinct from old.owner_id then
    raise exception 'The owner of a shop can''t be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists shops_owner_stays on public.shops;
create trigger shops_owner_stays
  before update on public.shops
  for each row execute function public.shop_owner_stays();

-- 2. A worker can't write a fake buying price into a sale.
--    Workers' phones never have buying prices, so their sale lines arrive
--    without one and the database fills it in from the product. A worker's
--    login could send its own number instead (say 1), and the owner's profit
--    would then be wrong. Now, for workers, the product's price is always used.
create or replace function public.fill_unit_cost()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.unit_cost is null
     or (auth.uid() is not null and not public.is_shop_owner(new.shop_id)) then
    select cost_price into new.unit_cost from products where id = new.product_id and shop_id = new.shop_id;
  end if;
  return new;
end;
$$;

-- 3. Only the owner sets buying prices, on new products too.
--    Workers may add a product (the app lets them), but the app never shows
--    them the buying price. A worker's login could still send one; it is
--    left empty now and the owner fills it in.
create or replace function public.only_owner_sets_new_cost()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_shop_owner(new.shop_id) then
    new.cost_price := null;
  end if;
  return new;
end;
$$;
drop trigger if exists products_only_owner_sets_new_cost on public.products;
create trigger products_only_owner_sets_new_cost
  before insert on public.products
  for each row execute function public.only_owner_sets_new_cost();

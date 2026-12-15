-- Eighth migration: workers log in on their own phones.
--
-- How it works:
-- 1. The owner adds a worker (More → Staff) with the worker's email.
-- 2. The worker makes an account with that same email on their own phone.
-- 3. When they log in, join_shop_by_invite() finds the email in `staff`
--    and makes them a member of the shop, with the role the owner chose.
-- Removing the worker from Staff takes their access away again.

-- The worker's email (set by the owner), and the login it belongs to
-- (filled in when the worker joins).
alter table public.staff add column email text;
alter table public.staff add column user_id uuid references auth.users (id) on delete set null;
create unique index staff_shop_email_idx on public.staff (shop_id, lower(email)) where email is not null;

-- Called by the app right after a worker logs in. Returns the shop's id,
-- or null when no shop has added this email.
-- "security definer" lets it add the shop_members row, which a worker
-- could not do by themselves.
create function public.join_shop_by_invite()
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  invite record;
begin
  select * into invite from staff
  where email is not null
    and lower(email) = lower(auth.jwt() ->> 'email')
    and (user_id is null or user_id = auth.uid())
  order by created_at
  limit 1;
  if not found then
    return null;
  end if;

  insert into shop_members (shop_id, user_id, role)
  values (invite.shop_id, auth.uid(), invite.role)
  on conflict (shop_id, user_id) do nothing;
  update staff set user_id = auth.uid() where id = invite.id;
  return invite.shop_id;
end;
$$;
revoke all on function public.join_shop_by_invite() from public, anon;
grant execute on function public.join_shop_by_invite() to authenticated;

-- When the owner removes a worker from Staff, they stop being a member,
-- so their login can no longer read or change the shop.
create function public.remove_member_with_staff()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if old.user_id is not null and old.role <> 'owner' then
    delete from shop_members where shop_id = old.shop_id and user_id = old.user_id;
  end if;
  return old;
end;
$$;
create trigger staff_remove_member
  after delete on public.staff
  for each row execute function public.remove_member_with_staff();

-- Workers' phones never receive buying prices (see powersync/sync-config.yaml),
-- so a sale made on a worker's phone has no unit_cost. Fill it in here from
-- the product, so the owner's profit stays right.
create function public.fill_unit_cost()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.unit_cost is null then
    select cost_price into new.unit_cost from products where id = new.product_id;
  end if;
  return new;
end;
$$;
create trigger sale_items_fill_unit_cost
  before insert on public.sale_items
  for each row execute function public.fill_unit_cost();

-- Buying prices and PINs stay hidden from workers outside the app too.
-- The app never reads these tables straight from Supabase (PowerSync brings
-- the data), so logged-in users may only read the harmless columns here.
-- PowerSync itself uses powersync_role, which can still read everything.
revoke select on public.products from authenticated;
grant select (id, shop_id, name, barcode, price, category, emoji, low_stock_at, created_at)
  on public.products to authenticated;
revoke select on public.sale_items from authenticated;
grant select (id, shop_id, sale_id, product_id, qty, unit_price) on public.sale_items to authenticated;
revoke select on public.staff from authenticated;
grant select (id, shop_id, name, role, email, user_id, created_at) on public.staff to authenticated;

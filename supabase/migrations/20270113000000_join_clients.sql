-- One client who was added twice (two phones with no internet), joined into one
-- by the owner (Credit → the client → Edit → Join with another client).
-- Run it after the other migrations, the same way (SQL editor → paste → Run).
-- Safe to run again. PowerSync needs no change. Until it is run, the sales and
-- the credit still move to the client that stays, but the other one comes back
-- in the list with nothing on it.

-- The client this one was joined into. The row stays, hidden in the app, so a
-- phone with no internet can still send a sale or a payment it made for it.
alter table public.customers add column if not exists joined_to uuid references public.customers (id) on delete cascade;
create index if not exists customers_joined_to on public.customers (joined_to) where joined_to is not null;

-- 1. Joining: only an owner's edit does it, only inside one shop, and never in
--    a circle (two phones that each joined the two the other way round).
create or replace function public.check_joined_client()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  target customers%rowtype;
begin
  if tg_op = 'INSERT' then
    new.joined_to := null;
    return new;
  end if;
  if new.joined_to is not distinct from old.joined_to or new.joined_to is null then
    return new;
  end if;
  -- One join at a time in a shop, so the next lines see the other one's.
  perform 1 from shops where id = new.shop_id for update;
  select * into target from customers where id = new.joined_to;
  if target.shop_id is distinct from new.shop_id then
    raise exception 'This row points at another shop''s data' using errcode = '42501';
  end if;
  new.joined_to := coalesce(target.joined_to, target.id);
  if new.joined_to = new.id then
    new.joined_to := null;
  end if;
  return new;
end;
$$;
drop trigger if exists customers_check_joined on public.customers;
create trigger customers_check_joined before insert or update of joined_to on public.customers
  for each row execute function public.check_joined_client();

-- 2. Everything of the client goes to the one that stays, also what the
--    owner's phone had not seen yet.
create or replace function public.move_joined_client()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.joined_to is null or new.joined_to is not distinct from old.joined_to then
    return null;
  end if;
  update customers set joined_to = new.joined_to where joined_to = new.id;
  update sales set customer_id = new.joined_to where customer_id = new.id;
  update credit_entries set customer_id = new.joined_to where customer_id = new.id;
  update orders set customer_id = new.joined_to where customer_id = new.id;
  return null;
end;
$$;
drop trigger if exists customers_move_joined on public.customers;
create trigger customers_move_joined after update of joined_to on public.customers
  for each row execute function public.move_joined_client();

-- 3. A sale, payment or order that arrives later, from a phone that had no
--    internet, goes to the one that stays too. (The lock waits for a join that
--    is being saved at this very moment.)
create or replace function public.use_joined_client()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  other uuid;
begin
  if new.customer_id is not null then
    select joined_to into other from customers where id = new.customer_id and shop_id = new.shop_id for share;
    if other is not null then
      new.customer_id := other;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists sales_joined_client on public.sales;
create trigger sales_joined_client before insert or update of customer_id on public.sales
  for each row execute function public.use_joined_client();
drop trigger if exists credit_entries_joined_client on public.credit_entries;
create trigger credit_entries_joined_client before insert or update of customer_id on public.credit_entries
  for each row execute function public.use_joined_client();
drop trigger if exists orders_joined_client on public.orders;
create trigger orders_joined_client before insert or update of customer_id on public.orders
  for each row execute function public.use_joined_client();

-- 4. Deleting a client added by mistake must never delete credit that another
--    phone wrote for them meanwhile. The delete is refused then, as it already
--    is for a client with sales, and the client comes back to the phone.
alter table public.credit_entries drop constraint if exists credit_entries_customer_id_fkey;
alter table public.credit_entries add constraint credit_entries_customer_id_fkey
  foreign key (customer_id) references public.customers (id);

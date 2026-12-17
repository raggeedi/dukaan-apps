-- Restaurant mode: one app, one database. A business is a 'shop' or a
-- 'restaurant' (picked at signup, changeable in More). A restaurant uses the
-- same products table for its menu (dishes), the same sales for paid bills
-- and the same credit book. It adds tables, open orders and day expenses.
-- Run it after the other migrations, the same way (SQL editor → paste → Run).

-- 1. What kind of business this is.
alter table public.shops
  add column business_type text not null default 'shop' check (business_type in ('shop', 'restaurant'));

-- 2. A dish that ran out today: the day (on the phone, 'YYYY-MM-DD') it was
--    switched off. The next day it shows again by itself.
alter table public.products add column sold_out_on text;
grant select (sold_out_on) on public.products to authenticated;

-- 3. The restaurant's tables ("1", "2", "Family").
create table public.restaurant_tables (
  id         uuid primary key,          -- made on the phone
  shop_id    uuid not null references public.shops (id) on delete cascade,
  name       text not null,
  sort       integer not null default 0,
  created_at timestamptz not null default now()
);
create index restaurant_tables_shop_idx on public.restaurant_tables (shop_id);

-- 4. An open order: at a table, a takeaway, or a delivery. When the bill is
--    paid it becomes a normal sale (sale_id) and the order is closed.
create table public.orders (
  id            uuid primary key,
  shop_id       uuid not null references public.shops (id) on delete cascade,
  number        integer,                                  -- "#14", counted per day on the phone
  kind          text not null check (kind in ('table', 'takeaway', 'delivery')),
  table_id      uuid references public.restaurant_tables (id) on delete set null,
  customer_id   uuid references public.customers (id) on delete set null,
  customer_name text,
  phone         text,
  address       text,                                     -- delivery only
  rider         text,                                     -- delivery only: the boda rider
  delivery_fee  integer not null default 0 check (delivery_fee >= 0),
  status        text not null default 'open' check (status in ('open', 'paid', 'cancelled')),
  bill_asked_at timestamptz,                              -- the table asked for the bill
  out_at        timestamptz,                              -- delivery left with the rider
  sale_id       uuid references public.sales (id) on delete set null,
  staff_id      uuid references public.staff (id) on delete set null,
  created_at    timestamptz not null default now(),
  closed_at     timestamptz
);
create index orders_shop_idx on public.orders (shop_id, status);

-- 5. The dishes of an order. sent_at empty = not sent to the kitchen yet.
create table public.order_items (
  id         uuid primary key,
  shop_id    uuid not null references public.shops (id) on delete cascade,
  order_id   uuid not null references public.orders (id) on delete cascade,
  product_id uuid not null references public.products (id),
  qty        integer not null check (qty > 0),
  unit_price integer not null check (unit_price >= 0),
  note       text,                                        -- "without pepper"
  sent_at    timestamptz,
  ready_at   timestamptz,
  served_at  timestamptz,
  staff_id   uuid references public.staff (id) on delete set null,
  created_at timestamptz not null default now()
);
create index order_items_order_idx on public.order_items (order_id);

-- 6. Money spent during the day (gas, market, staff), for the daily profit.
create table public.expenses (
  id         uuid primary key,
  shop_id    uuid not null references public.shops (id) on delete cascade,
  amount     integer not null check (amount > 0),
  note       text,
  paid_by    text,
  staff_id   uuid references public.staff (id) on delete set null,
  created_at timestamptz not null default now()
);
create index expenses_shop_idx on public.expenses (shop_id, created_at);

-- ---------- Who may do what ----------
alter table public.restaurant_tables enable row level security;
alter table public.orders            enable row level security;
alter table public.order_items       enable row level security;
alter table public.expenses          enable row level security;

-- Tables: everyone reads, the owner adds, renames and removes them.
create policy "members read tables" on public.restaurant_tables
  for select using (public.is_shop_member(shop_id));
create policy "owner adds tables" on public.restaurant_tables
  for insert with check (public.is_shop_owner(shop_id));
create policy "owner edits tables" on public.restaurant_tables
  for update using (public.is_shop_owner(shop_id));
create policy "owner removes tables" on public.restaurant_tables
  for delete using (public.is_shop_owner(shop_id));

-- Orders and their dishes: waiters and cooks add and change them
-- (a dish not sent yet can be taken off again).
create policy "members read orders" on public.orders
  for select using (public.is_shop_member(shop_id));
create policy "members add orders" on public.orders
  for insert with check (public.is_shop_member(shop_id));
create policy "members edit orders" on public.orders
  for update using (public.is_shop_member(shop_id));
create policy "owner deletes orders" on public.orders
  for delete using (public.is_shop_owner(shop_id));

create policy "members read order items" on public.order_items
  for select using (public.is_shop_member(shop_id));
create policy "members add order items" on public.order_items
  for insert with check (public.is_shop_member(shop_id));
create policy "members edit order items" on public.order_items
  for update using (public.is_shop_member(shop_id));
create policy "members remove order items" on public.order_items
  for delete using (public.is_shop_member(shop_id));

-- Expenses: anyone can write one down; only the owner removes them.
create policy "members read expenses" on public.expenses
  for select using (public.is_shop_member(shop_id));
create policy "members add expenses" on public.expenses
  for insert with check (public.is_shop_member(shop_id));
create policy "owner deletes expenses" on public.expenses
  for delete using (public.is_shop_owner(shop_id));

-- Like every other table: nothing new can be written while the shop is
-- waiting for approval or its month has ended.
create policy "shop is approved and paid" on public.restaurant_tables as restrictive for insert with check (public.shop_can_write(shop_id));
create policy "shop is approved and paid" on public.orders            as restrictive for insert with check (public.shop_can_write(shop_id));
create policy "shop is approved and paid" on public.order_items       as restrictive for insert with check (public.shop_can_write(shop_id));
create policy "shop is approved and paid" on public.expenses          as restrictive for insert with check (public.shop_can_write(shop_id));
create policy "shop is approved and paid (edit)" on public.restaurant_tables as restrictive for update using (public.shop_can_write(shop_id));
create policy "shop is approved and paid (edit)" on public.orders            as restrictive for update using (public.shop_can_write(shop_id));
create policy "shop is approved and paid (edit)" on public.order_items       as restrictive for update using (public.shop_can_write(shop_id));

grant select, insert, update, delete on public.restaurant_tables, public.orders, public.order_items, public.expenses to authenticated;
grant select on public.restaurant_tables, public.orders, public.order_items, public.expenses to powersync_role;

-- ---------- Admin page: show each business's type ----------
drop function public.admin_shops();
create function public.admin_shops()
returns table (
  shop_id uuid, name text, phone text, owner_email text, created_at timestamptz,
  approved_at timestamptz, paid_until timestamptz, last_paid_at timestamptz, rejected boolean,
  business_type text
)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not is_app_admin() then
    raise exception 'Only the Geeldoon admin can do this';
  end if;
  return query
    select s.id, s.name, s.phone, u.email::text, s.created_at,
           a.approved_at, a.paid_until, a.last_paid_at, coalesce(a.rejected, false),
           s.business_type
    from shops s
    left join shop_access a on a.shop_id = s.id
    left join auth.users u on u.id = s.owner_id
    order by s.created_at desc;
end;
$$;
revoke all on function public.admin_shops() from public, anon;
grant execute on function public.admin_shops() to authenticated;

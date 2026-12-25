-- ALL migrations in one file, to paste into the Supabase SQL editor once.
-- Made from supabase/migrations/ (run: npm run sql:all). Don't edit by hand.

-- ===== 20261215000000_shops_and_products.sql =====
-- First Supabase migration: shops, who belongs to them, and products.
-- Run it once in the Supabase SQL editor (or with `supabase db push`).

-- A shop. Every other row in the app points to one of these.
create table public.shops (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  currency   text not null default 'UGX',
  owner_id   uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

-- Which logged-in users may use which shop, and as what.
create table public.shop_members (
  shop_id  uuid not null references public.shops (id) on delete cascade,
  user_id  uuid not null references auth.users (id) on delete cascade,
  role     text not null default 'cashier' check (role in ('owner', 'cashier')),
  pin_hash text,
  primary key (shop_id, user_id)
);

-- The things a shop sells. Same columns as src/db/schema.ts.
-- The id has no default on purpose: the phone makes it, so an offline
-- product already has its final id before it reaches Supabase.
create table public.products (
  id           uuid primary key,
  shop_id      uuid not null references public.shops (id) on delete cascade,
  name         text not null,
  barcode      text,
  price        integer not null check (price >= 0),
  category     text,
  emoji        text,
  low_stock_at integer default 5,
  created_at   timestamptz not null default now()
);
create index products_shop_id_idx on public.products (shop_id);

-- ---------- Row Level Security ----------
-- With RLS on, a user can only touch rows the policies below allow.
-- Without it, anyone with the app's public key could read every shop.

alter table public.shops        enable row level security;
alter table public.shop_members enable row level security;
alter table public.products     enable row level security;

-- Helper: is the logged-in user a member of this shop?
-- "security definer" lets it read shop_members even though RLS is on there.
create function public.is_shop_member(p_shop_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from shop_members
    where shop_id = p_shop_id and user_id = auth.uid()
  );
$$;

create policy "members see their shops" on public.shops
  for select using (public.is_shop_member(id) or owner_id = auth.uid());
create policy "users create their own shops" on public.shops
  for insert with check (owner_id = auth.uid());

create policy "members see members of their shops" on public.shop_members
  for select using (public.is_shop_member(shop_id));

create policy "members read products" on public.products
  for select using (public.is_shop_member(shop_id));
create policy "members add products" on public.products
  for insert with check (public.is_shop_member(shop_id));
create policy "members edit products" on public.products
  for update using (public.is_shop_member(shop_id));

-- When someone creates a shop, make them its owner member automatically.
create function public.add_owner_as_member()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into shop_members (shop_id, user_id, role) values (new.id, new.owner_id, 'owner');
  return new;
end;
$$;

create trigger shops_add_owner
  after insert on public.shops
  for each row execute function public.add_owner_as_member();

-- ===== 20261216000000_stock_moves.sql =====
-- Second migration: stock moves (every change to how many of a product a shop has).
-- Run it after the first migration, the same way.

-- Insert-only: a row is never edited or deleted. To fix a mistake, add a new row.
-- Same columns as stock_moves in src/db/schema.ts.
create table public.stock_moves (
  id         uuid primary key,          -- made on the phone, like products
  shop_id    uuid not null references public.shops (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  qty_change integer not null,          -- +10 delivery, -2 sale, +/- count fix
  reason     text not null check (reason in ('restock', 'sale', 'adjust')),
  created_at timestamptz not null default now(),  -- time on the phone
  synced_at  timestamptz not null default now()   -- time it reached the cloud
);
create index stock_moves_product_idx on public.stock_moves (product_id);
create index stock_moves_shop_idx on public.stock_moves (shop_id);

-- Stock on hand per product, always correct after sync.
-- security_invoker makes the view obey the RLS rules of the tables below.
create view public.product_stock with (security_invoker = true) as
  select p.id as product_id, p.shop_id, coalesce(sum(m.qty_change), 0) as on_hand
  from public.products p
  left join public.stock_moves m on m.product_id = p.id
  group by p.id;

alter table public.stock_moves enable row level security;

-- Members may read and add moves for their own shop. There is no update or
-- delete policy, so nobody can change stock history, even with a tampered phone.
create policy "members read stock moves" on public.stock_moves
  for select using (public.is_shop_member(shop_id));
create policy "members add stock moves" on public.stock_moves
  for insert with check (public.is_shop_member(shop_id));

-- ===== 20261217000000_customers_and_sales.sql =====
-- Third migration: clients, and the sales (receipts) with their items.
-- Same columns as customers, sales and sale_items in src/db/schema.ts.

-- Clients of the shop. A walk-in buyer is not stored here.
create table public.customers (
  id         uuid primary key,          -- made on the phone
  shop_id    uuid not null references public.shops (id) on delete cascade,
  name       text not null,
  phone      text,
  created_at timestamptz not null default now()
);
create index customers_shop_idx on public.customers (shop_id);

-- One row per finished sale. Insert-only.
create table public.sales (
  id           uuid primary key,
  shop_id      uuid not null references public.shops (id) on delete cascade,
  customer_id  uuid references public.customers (id),   -- null = walk-in
  total        integer not null check (total >= 0),
  paid_by      text not null check (paid_by in ('cash', 'airtel', 'momo')),
  cash_given   integer,                                  -- cash only
  change_given integer,                                  -- cash only
  created_at   timestamptz not null default now(),       -- time on the phone
  synced_at    timestamptz not null default now()        -- time it reached the cloud
);
create index sales_shop_idx on public.sales (shop_id, created_at);
create index sales_customer_idx on public.sales (customer_id);

-- What was in each sale, with the price at the moment of sale. Insert-only.
create table public.sale_items (
  id         uuid primary key,
  shop_id    uuid not null references public.shops (id) on delete cascade,
  sale_id    uuid not null references public.sales (id) on delete cascade,
  product_id uuid not null references public.products (id),
  qty        integer not null check (qty > 0),
  unit_price integer not null check (unit_price >= 0)
);
create index sale_items_sale_idx on public.sale_items (sale_id);

alter table public.customers  enable row level security;
alter table public.sales      enable row level security;
alter table public.sale_items enable row level security;

-- Clients can be added and edited (e.g. a new phone number).
create policy "members read customers" on public.customers
  for select using (public.is_shop_member(shop_id));
create policy "members add customers" on public.customers
  for insert with check (public.is_shop_member(shop_id));
create policy "members edit customers" on public.customers
  for update using (public.is_shop_member(shop_id));

-- Sales and their items can only be read and added, never changed or deleted.
create policy "members read sales" on public.sales
  for select using (public.is_shop_member(shop_id));
create policy "members add sales" on public.sales
  for insert with check (public.is_shop_member(shop_id));
create policy "members read sale items" on public.sale_items
  for select using (public.is_shop_member(shop_id));
create policy "members add sale items" on public.sale_items
  for insert with check (public.is_shop_member(shop_id));

-- ===== 20261218000000_credit_entries.sql =====
-- Fourth migration: the credit book (who demands money from whom).
-- Same columns as credit_entries in src/db/schema.ts.

-- How a sale changed the client's book: + you demand it from them,
-- - they left extra and demand it from you, 0 = paid exactly.
alter table public.sales add column book_change integer not null default 0;

-- Every change between the shop and a client. Insert-only.
create table public.credit_entries (
  id          uuid primary key,          -- made on the phone
  shop_id     uuid not null references public.shops (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  amount      integer not null check (amount <> 0),   -- + you demand, − client paid/demands
  sale_id     uuid references public.sales (id),      -- the sale it came from
  paid_by     text check (paid_by in ('cash', 'airtel', 'momo')),  -- for repayments
  created_at  timestamptz not null default now(),     -- time on the phone
  synced_at   timestamptz not null default now()      -- time it reached the cloud
);
create index credit_entries_customer_idx on public.credit_entries (customer_id);

-- Each client's balance: above 0 you demand it, below 0 the client demands it.
create view public.customer_balances with (security_invoker = true) as
  select c.id as customer_id, c.shop_id, coalesce(sum(e.amount), 0) as balance
  from public.customers c
  left join public.credit_entries e on e.customer_id = c.id
  group by c.id;

alter table public.credit_entries enable row level security;

-- Read and add only: nobody can quietly erase or change the book.
create policy "members read credit" on public.credit_entries
  for select using (public.is_shop_member(shop_id));
create policy "members add credit" on public.credit_entries
  for insert with check (public.is_shop_member(shop_id));

-- ===== 20261219000000_buying_price.sql =====
-- Fifth migration: buying prices, so reports can show profit.

-- What the shop pays for one (optional).
alter table public.products add column cost_price integer check (cost_price >= 0);

-- The buying price at the moment of sale, so old profit stays correct
-- even if the buying price changes later.
alter table public.sale_items add column unit_cost integer check (unit_cost >= 0);

-- ===== 20261220000000_staff.sql =====
-- Sixth migration: staff who use the app with a PIN (no email login needed).
-- Same columns as staff in src/db/schema.ts. The shop name and currency
-- already live in the `shops` table from the first migration.

create table public.staff (
  id         uuid primary key,          -- made on the phone
  shop_id    uuid not null references public.shops (id) on delete cascade,
  name       text not null,
  role       text not null default 'cashier' check (role in ('owner', 'cashier')),
  pin_hash   text,                      -- scrambled PIN, never the PIN itself
  created_at timestamptz not null default now()
);
create index staff_shop_idx on public.staff (shop_id);

alter table public.staff enable row level security;

-- Helper: is the logged-in user the owner of this shop?
create function public.is_shop_owner(p_shop_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from shop_members
    where shop_id = p_shop_id and user_id = auth.uid() and role = 'owner'
  );
$$;

-- Everyone in the shop can see the staff list (to switch user),
-- but only the owner can add, change or remove staff.
create policy "members read staff" on public.staff
  for select using (public.is_shop_member(shop_id));
create policy "owner adds staff" on public.staff
  for insert with check (public.is_shop_owner(shop_id));
create policy "owner edits staff" on public.staff
  for update using (public.is_shop_owner(shop_id));
create policy "owner removes staff" on public.staff
  for delete using (public.is_shop_owner(shop_id));

-- Only the owner may change the shop's name or currency.
create policy "owner edits shop" on public.shops
  for update using (public.is_shop_owner(id));

-- ===== 20261221000000_online_sync.sql =====
-- Seventh migration: what online sync needs.

-- 1. Logged-in users may use the tables (Row Level Security above still
--    decides WHICH rows). Supabase usually does this already; this makes sure.
grant select, insert, update, delete on all tables in schema public to authenticated;

-- 2. The owner may delete rows, so "Clear demo data" works online too.
--    Cashiers still can't delete or change sales, stock or the credit book.
create policy "owner deletes products" on public.products
  for delete using (public.is_shop_owner(shop_id));
create policy "owner deletes stock moves" on public.stock_moves
  for delete using (public.is_shop_owner(shop_id));
create policy "owner deletes customers" on public.customers
  for delete using (public.is_shop_owner(shop_id));
create policy "owner deletes sales" on public.sales
  for delete using (public.is_shop_owner(shop_id));
create policy "owner deletes sale items" on public.sale_items
  for delete using (public.is_shop_owner(shop_id));
create policy "owner deletes credit" on public.credit_entries
  for delete using (public.is_shop_owner(shop_id));

-- 3. A "publication" tells Postgres to send every change to PowerSync,
--    which then passes it on to the phones. It must be called "powersync".
create publication powersync for all tables;

-- ===== 20261222000000_staff_logins.sql =====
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

-- ===== 20261223000000_staff_on_sales.sql =====
-- Ninth migration: remember who made each sale, credit entry and stock change,
-- for the "Sales by staff" card in Report. Empty (null) for older rows.

alter table public.sales          add column staff_id uuid references public.staff (id) on delete set null;
alter table public.credit_entries add column staff_id uuid references public.staff (id) on delete set null;
alter table public.stock_moves    add column staff_id uuid references public.staff (id) on delete set null;

-- A worker logged in on their own phone can only write rows as themselves:
-- whatever staff_id their phone sends, it is set to their own staff row.
-- (The owner's phone may be shared, so there the person picked under
-- "Switch user" is kept.)
create function public.stamp_worker_staff_id()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_shop_owner(new.shop_id) then
    new.staff_id := (select id from staff where shop_id = new.shop_id and user_id = auth.uid() limit 1);
  end if;
  return new;
end;
$$;

create trigger sales_stamp_staff before insert on public.sales
  for each row execute function public.stamp_worker_staff_id();
create trigger credit_entries_stamp_staff before insert on public.credit_entries
  for each row execute function public.stamp_worker_staff_id();
create trigger stock_moves_stamp_staff before insert on public.stock_moves
  for each row execute function public.stamp_worker_staff_id();

-- ===== 20261224000000_shop_approval.sql =====
-- Tenth migration: Geeldoon approves every shop, and shops pay monthly.
--
-- How it works:
-- 1. A new shop signs up in the app. It waits, locked, until the Geeldoon
--    admin approves it on the admin page (More → Geeldoon shops).
-- 2. Approving starts a free month: paid_until = now + 1 month.
-- 3. When paid_until passes, the app locks the shop. Its data stays safe.
-- 4. When the shop pays, the admin taps "Paid · +1 month".
--
-- To make yourself the admin, run this once in the SQL editor with your
-- own login email (after you have made an account in the app):
--   insert into public.app_admins (user_id)
--   select id from auth.users where email = 'you@example.com';

-- The shop owner's phone (WhatsApp) number, typed when they sign up.
alter table public.shops add column phone text;

-- Each shop's approval and how long it has paid for. Shops can't change
-- this table: only the admin functions below write to it.
create table public.shop_access (
  shop_id      uuid primary key references public.shops (id) on delete cascade,
  approved_at  timestamptz,          -- null = still waiting for approval
  paid_until   timestamptz,          -- the shop locks after this time
  last_paid_at timestamptz,          -- null = still on the free month
  rejected     boolean not null default false,
  created_at   timestamptz not null default now()
);
alter table public.shop_access enable row level security;
-- No policies on purpose: nobody reads or writes it directly. The app uses
-- my_shop_access() and the admin functions, which check who is asking.

-- Who may open the admin page.
create table public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.app_admins enable row level security;

create function public.is_app_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from app_admins where user_id = auth.uid());
$$;

-- Every new shop gets a row here, waiting for approval.
create function public.add_shop_access()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into shop_access (shop_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;
create trigger shops_add_access
  after insert on public.shops
  for each row execute function public.add_shop_access();

-- Shops that already exist are approved now and get one free month.
insert into public.shop_access (shop_id, approved_at, paid_until)
select id, now(), now() + interval '1 month' from public.shops
on conflict do nothing;

-- ---------- For the app ----------

-- This shop's approval and paid-until date, plus the server's clock
-- (so a phone with a wrong date still locks at the right time).
create function public.my_shop_access(p_shop_id uuid)
returns json
language plpgsql stable security definer set search_path = public
as $$
declare
  a shop_access;
begin
  if not is_shop_member(p_shop_id) then
    raise exception 'Not a member of this shop';
  end if;
  select * into a from shop_access where shop_id = p_shop_id;
  return json_build_object(
    'approved_at', a.approved_at,
    'paid_until', a.paid_until,
    'last_paid_at', a.last_paid_at,
    'rejected', coalesce(a.rejected, false),
    'is_admin', is_app_admin(),
    'now', now()
  );
end;
$$;

-- May this shop's phones still send changes? Approved, and paid until less
-- than 7 days ago. The 7 extra days let sales made just before the lock
-- (on a phone that was offline) still reach the online database.
create function public.shop_can_write(p_shop_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from shop_access
    where shop_id = p_shop_id
      and approved_at is not null
      and not rejected
      and paid_until + interval '7 days' > now()
  );
$$;

-- "Restrictive" policies are added on top of the existing ones: a change
-- must pass these AND the old rules. So a locked shop can still read its
-- data, but can't add or change anything online.
create policy "shop is approved and paid" on public.products       as restrictive for insert with check (public.shop_can_write(shop_id));
create policy "shop is approved and paid" on public.stock_moves    as restrictive for insert with check (public.shop_can_write(shop_id));
create policy "shop is approved and paid" on public.customers      as restrictive for insert with check (public.shop_can_write(shop_id));
create policy "shop is approved and paid" on public.sales          as restrictive for insert with check (public.shop_can_write(shop_id));
create policy "shop is approved and paid" on public.sale_items     as restrictive for insert with check (public.shop_can_write(shop_id));
create policy "shop is approved and paid" on public.credit_entries as restrictive for insert with check (public.shop_can_write(shop_id));
create policy "shop is approved and paid" on public.staff          as restrictive for insert with check (public.shop_can_write(shop_id));
create policy "shop is approved and paid (edit)" on public.products       as restrictive for update using (public.shop_can_write(shop_id));
create policy "shop is approved and paid (edit)" on public.stock_moves    as restrictive for update using (public.shop_can_write(shop_id));
create policy "shop is approved and paid (edit)" on public.customers      as restrictive for update using (public.shop_can_write(shop_id));
create policy "shop is approved and paid (edit)" on public.sales          as restrictive for update using (public.shop_can_write(shop_id));
create policy "shop is approved and paid (edit)" on public.sale_items     as restrictive for update using (public.shop_can_write(shop_id));
create policy "shop is approved and paid (edit)" on public.credit_entries as restrictive for update using (public.shop_can_write(shop_id));
create policy "shop is approved and paid (edit)" on public.staff          as restrictive for update using (public.shop_can_write(shop_id));
create policy "shop is approved and paid (edit)" on public.shops          as restrictive for update using (public.shop_can_write(id));

-- ---------- For the admin page ----------

create function public.admin_shops()
returns table (
  shop_id uuid, name text, phone text, owner_email text, created_at timestamptz,
  approved_at timestamptz, paid_until timestamptz, last_paid_at timestamptz, rejected boolean
)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not is_app_admin() then
    raise exception 'Only the Geeldoon admin can do this';
  end if;
  return query
    select s.id, s.name, s.phone, u.email::text, s.created_at,
           a.approved_at, a.paid_until, a.last_paid_at, coalesce(a.rejected, false)
    from shops s
    left join shop_access a on a.shop_id = s.id
    left join auth.users u on u.id = s.owner_id
    order by s.created_at desc;
end;
$$;

-- Approve a waiting shop: its free month starts now.
create function public.admin_approve_shop(p_shop_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not is_app_admin() then
    raise exception 'Only the Geeldoon admin can do this';
  end if;
  insert into shop_access (shop_id) values (p_shop_id) on conflict do nothing;
  update shop_access
  set approved_at = now(), paid_until = now() + interval '1 month', rejected = false
  where shop_id = p_shop_id and approved_at is null;
end;
$$;

-- Say no to a waiting shop (it can be approved later after all).
create function public.admin_reject_shop(p_shop_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not is_app_admin() then
    raise exception 'Only the Geeldoon admin can do this';
  end if;
  update shop_access set rejected = true where shop_id = p_shop_id and approved_at is null;
end;
$$;

-- The shop paid: one more month, counted from today if it had already
-- ended, or from its current end date if it hadn't.
create function public.admin_add_month(p_shop_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not is_app_admin() then
    raise exception 'Only the Geeldoon admin can do this';
  end if;
  update shop_access
  set paid_until = greatest(coalesce(paid_until, now()), now()) + interval '1 month',
      last_paid_at = now(),
      approved_at = coalesce(approved_at, now()),
      rejected = false
  where shop_id = p_shop_id;
end;
$$;

-- Lock a shop straight away.
create function public.admin_lock_shop(p_shop_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not is_app_admin() then
    raise exception 'Only the Geeldoon admin can do this';
  end if;
  update shop_access set paid_until = now() where shop_id = p_shop_id;
end;
$$;

revoke all on function public.my_shop_access(uuid) from public, anon;
revoke all on function public.admin_shops() from public, anon;
revoke all on function public.admin_approve_shop(uuid) from public, anon;
revoke all on function public.admin_reject_shop(uuid) from public, anon;
revoke all on function public.admin_add_month(uuid) from public, anon;
revoke all on function public.admin_lock_shop(uuid) from public, anon;
grant execute on function public.my_shop_access(uuid) to authenticated;
grant execute on function public.admin_shops() to authenticated;
grant execute on function public.admin_approve_shop(uuid) to authenticated;
grant execute on function public.admin_reject_shop(uuid) to authenticated;
grant execute on function public.admin_add_month(uuid) to authenticated;
grant execute on function public.admin_lock_shop(uuid) to authenticated;

-- ===== 20261225000000_powersync_reads_new_tables.sql =====
-- Eleventh migration: let PowerSync read the tables added by the tenth.
--
-- PowerSync copies every change in the database (the "powersync"
-- publication covers ALL tables). Its login, powersync_role, was only given
-- read access to the tables that existed when it was set up. When the admin
-- approved a shop, PowerSync saw a change in shop_access, could not read
-- that table, and stopped. Every phone then stayed on "Connecting…".

grant select on public.shop_access, public.app_admins to powersync_role;

-- Tables added later get read access straight away, so this can't happen again.
alter default privileges in schema public grant select on tables to powersync_role;

-- ===== 20261226000000_admin_sets_password.sql =====
-- Twelfth migration: the MarketPro admin can give any login a new password.
--
-- For when "Forgot password?" emails don't arrive. On the admin page
-- (More → MarketPro shops → "New password for a login") type the person's
-- email and a new password, then tell them the password on WhatsApp.
-- It also confirms the email, so a new login that never got its
-- "confirm your email" message can log in straight away.

create function public.admin_set_password(p_email text, p_password text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  found_id uuid;
begin
  if not is_app_admin() then
    raise exception 'Only the MarketPro admin can do this';
  end if;
  if length(coalesce(p_password, '')) < 6 then
    raise exception 'The password must have 6 or more letters';
  end if;
  update auth.users
  set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      updated_at = now()
  where lower(email) = lower(trim(p_email))
  returning id into found_id;
  if found_id is null then
    raise exception 'No login has this email yet. The person must make their login in the app first.';
  end if;
end;
$$;

revoke all on function public.admin_set_password(text, text) from public, anon;
grant execute on function public.admin_set_password(text, text) to authenticated;

-- ===== 20261227000000_sell_by_weight.sql =====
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

-- ===== 20261228000000_restaurant_mode.sql =====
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

-- ===== 20261229000000_countries_units_payments.sql =====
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

-- ===== 20261230000000_owner_converts_money.sql =====
-- When the owner changes the shop's money (More → Money and payments), every
-- saved amount changes with it: old sales, their items, the credit book and
-- expenses (orders could already be edited). Only the owner may change these
-- rows; cashiers still only add new ones.
create policy "owner edits sales" on public.sales
  for update using (public.is_shop_owner(shop_id));
create policy "owner edits sale items" on public.sale_items
  for update using (public.is_shop_owner(shop_id));
create policy "owner edits credit" on public.credit_entries
  for update using (public.is_shop_owner(shop_id));
create policy "owner edits expenses" on public.expenses
  for update using (public.is_shop_owner(shop_id));

-- ===== 20261231000000_security_checks.sql =====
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

-- ===== 20270101000000_keep_removed_staff.sql =====
-- Removing a worker (More → Staff → Remove) used to delete their staff row.
-- Every sale, credit entry and stock change they made then lost its staff_id
-- (on delete set null), so the Report showed those sales as "Unknown".
-- Now the row stays with removed_at set: the worker disappears from the app's
-- lists and loses access, but their name stays on what they did.
--
-- Run it after the other migrations, the same way (SQL editor → paste → Run),
-- BEFORE the app version that uses it goes live: that app writes removed_at,
-- and without this column its changes can't go up.
-- Then in the PowerSync dashboard paste powersync/sync-config.yaml again and
-- Deploy (the cashier stream now also sends removed_at).

alter table public.staff add column if not exists removed_at timestamptz;
grant select (removed_at) on public.staff to authenticated;

-- When a worker is removed, their login stops being a member of the shop
-- (the same as deleting the row did).
create or replace function public.remove_member_when_staff_removed()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.removed_at is not null and old.removed_at is null
     and old.user_id is not null and old.role <> 'owner' then
    delete from shop_members where shop_id = old.shop_id and user_id = old.user_id;
  end if;
  return new;
end;
$$;
drop trigger if exists staff_removed_member on public.staff;
create trigger staff_removed_member
  after update of removed_at on public.staff
  for each row execute function public.remove_member_when_staff_removed();

-- The owner can't "remove" themselves or another owner this way.
create or replace function public.owner_rows_stay()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.removed_at is not null and old.role = 'owner' then
    raise exception 'The owner can''t be removed' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists staff_owner_stays on public.staff;
create trigger staff_owner_stays
  before update of removed_at on public.staff
  for each row execute function public.owner_rows_stay();

-- A removed worker's email can't be used to join the shop again
-- (the owner adds them again as a new worker if they come back).
create or replace function public.join_shop_by_invite()
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  invite record;
begin
  select * into invite from staff
  where email is not null
    and removed_at is null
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

-- Workers added again with the same email: the unique email index only
-- counts workers who are still in the shop.
drop index if exists public.staff_shop_email_idx;
create unique index staff_shop_email_idx on public.staff (shop_id, lower(email))
  where email is not null and removed_at is null;

-- A worker who was removed and later added again has two staff rows with the
-- same login: stamp their new sales with the row that is still in the shop.
create or replace function public.stamp_worker_staff_id()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_shop_owner(new.shop_id) then
    new.staff_id := (
      select id from staff
      where shop_id = new.shop_id and user_id = auth.uid()
      order by removed_at is not null, created_at desc
      limit 1
    );
  end if;
  return new;
end;
$$;

-- ===== 20270102000000_security_audit.sql =====
-- Security audit (December 2026). Run it after the other migrations, the same
-- way (SQL editor → paste → Run). The app needs no change for it: it never does
-- what is refused here, only a tampered phone or a direct API call could.

-- 1. Joining a shop as a worker needs a CONFIRMED email.
--    Before, someone who knew a worker's email could make an account with it
--    and, if email confirmation was off or not finished, join the shop as that
--    worker. Now the login's email must have been confirmed (the link in the
--    email was tapped). Keep "Confirm email" switched on in Supabase:
--    Authentication → Sign In / Providers → Email → Confirm email.
create or replace function public.join_shop_by_invite()
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  me record;
  invite record;
begin
  select email, email_confirmed_at into me from auth.users where id = auth.uid();
  if me.email is null or me.email_confirmed_at is null then
    return null;
  end if;

  select * into invite from staff
  where email is not null
    and removed_at is null
    and lower(email) = lower(me.email)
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

-- 2. A worker may only switch a dish "sold out today" on or off.
--    The app lets only the owner edit products, but a worker's login could
--    rename products, change kg to pieces, delete (archive) them or change
--    their barcode straight through the API. Prices were already guarded.
create or replace function public.only_owner_sets_prices()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_shop_owner(old.shop_id)
     and (to_jsonb(new) - 'sold_out_on') is distinct from (to_jsonb(old) - 'sold_out_on') then
    raise exception 'Only the owner can change products' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- 3. The helper functions the rules use are for logged-in users only
--    (before, anyone with the app's public key could call them).
revoke all on function public.is_shop_member(uuid) from public, anon;
revoke all on function public.is_shop_owner(uuid) from public, anon;
revoke all on function public.is_app_admin() from public, anon;
revoke all on function public.shop_can_write(uuid) from public, anon;
grant execute on function public.is_shop_member(uuid) to authenticated;
grant execute on function public.is_shop_owner(uuid) to authenticated;
grant execute on function public.is_app_admin() to authenticated;
grant execute on function public.shop_can_write(uuid) to authenticated;

-- 4. A worker may not rename clients or change their phone number: the app
--    only lets workers add clients. (The owner still can.)
drop policy if exists "members edit customers" on public.customers;
create policy "owner edits customers" on public.customers
  for update using (public.is_shop_owner(shop_id));

-- ===== 20270103000000_pay_later_orders.sql =====
-- Pay later: a restaurant customer often pays only when the food has come.
-- The waiter saves the order ("Table 4", "blue shirt"), can change it until
-- it is paid, and every dish taken off keeps who took it off and why, so the
-- owner sees it on the Report. Run it after the other migrations, the same
-- way (SQL editor → paste → Run).

-- 1. Who the order is for: a table number or a few words ("blue shirt").
--    And a note when the whole order is cancelled ("waited too long").
alter table public.orders add column label text;
alter table public.orders add column cancel_note text;

-- 2. Rice, pasta and meat are sold by ¼, ½ and ¾ plate, like sale lines.
alter table public.order_items alter column qty type numeric(12, 4);

-- 3. A dish taken off an order is kept, crossed out, with the reason:
--      'changed' the customer changed his mind (not made yet)
--      'left'    the customer left before it came
--      'mistake' the waiter wrote it by mistake
--      'cooked'  it was cooked but not eaten: the owner sees it as food lost
alter table public.order_items add column removed_at timestamptz;
alter table public.order_items add column removed_reason text
  check (removed_reason in ('changed', 'left', 'mistake', 'cooked'));
alter table public.order_items add column removed_by uuid references public.staff (id) on delete set null;
alter table public.order_items add constraint order_items_removed_has_reason
  check ((removed_at is null) = (removed_reason is null));

-- 4. A paid or cancelled order can't be changed any more, so nobody can take
--    a dish off a bill after the money was taken. This is for workers:
--    the owner may still change them (changing the shop's money, Clear all).
create function public.closed_orders_stay_closed()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  st text;
begin
  if auth.uid() is null or public.is_shop_owner(coalesce(new.shop_id, old.shop_id)) then
    return coalesce(new, old);
  end if;
  select status into st from orders where id = coalesce(new.order_id, old.order_id);
  if st is not null and st <> 'open' then
    raise exception 'This order is closed' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger order_items_only_while_open
  before insert or update or delete on public.order_items
  for each row execute function public.closed_orders_stay_closed();

-- ===== 20270104000000_security_checks_2.sql =====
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

-- ===== 20270105000000_closed_orders_stay_closed.sql =====
-- Deep check (20 December 2026). Run it after the other migrations, the same
-- way (SQL editor → paste → Run). The app needs no change for it: it never
-- does what is refused here, only a tampered phone or a direct API call with a
-- worker's login could.

-- A paid or cancelled order stays closed, for workers.
-- The pay-later migration already stops a worker from changing the dishes of
-- a closed order. But the order row itself could still be changed: a worker's
-- login could set a paid order back to 'open', then take dishes off the bill
-- after the money was taken (or change the table, the note, the sale it points
-- to). Now a worker can only change an order while it is open. The owner may
-- still change closed orders (changing the shop's money, Clear all).
create or replace function public.closed_order_stays_closed()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or public.is_shop_owner(old.shop_id) then
    return coalesce(new, old);
  end if;
  if old.status <> 'open' then
    raise exception 'This order is closed' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;
drop trigger if exists orders_stay_closed on public.orders;
create trigger orders_stay_closed
  before update or delete on public.orders
  for each row execute function public.closed_order_stays_closed();

-- ===== 20270106000000_error_reports.sql =====
-- Error reports from phones. Run it after the other migrations, the same way
-- (SQL editor → paste → Run). Free: it uses this Supabase project, no other
-- service.
--
-- When the app crashes on a screen, fails to start, or Supabase refuses a
-- change from a phone, the phone writes down what went wrong and sends it
-- here when it has internet. The MarketPro admin sees the list on the admin
-- page (More → MarketPro shops → Problems from phones).
-- Nothing personal is sent: the error text, the app version, the screen
-- address, the phone's browser, and which shop (if it is an online shop).

create table public.app_errors (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),   -- when it reached us
  happened_at timestamptz,                          -- phone time when it happened
  shop_id     uuid references public.shops (id) on delete set null,
  user_id     uuid,                                 -- the login, if any
  kind        text not null,                        -- 'crash', 'start', 'sync', 'error'
  message     text not null,
  stack       text,
  app_version text,
  page        text,
  user_agent  text,
  times       integer not null default 1            -- same error again on that phone
);
create index app_errors_created_idx on public.app_errors (created_at desc);
create index app_errors_user_day_idx on public.app_errors (user_id, created_at);

-- Nobody reads or writes the table directly: phones use report_app_error(),
-- the admin uses admin_app_errors(). No policies on purpose.
alter table public.app_errors enable row level security;
revoke all on public.app_errors from anon, authenticated;

-- A phone sends one error. Anyone may call it (a phone that is not logged in
-- crashes too), so it keeps each field short, takes at most 100 reports a day
-- from one login and 2,000 a day from phones that are not logged in, and
-- throws away reports older than 60 days.
create function public.report_app_error(
  p_kind text, p_message text, p_stack text, p_app_version text, p_page text,
  p_user_agent text, p_shop_id uuid, p_happened_at timestamptz, p_times integer
)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  shop uuid := null;
  day_limit integer := 100;
begin
  if coalesce(p_message, '') = '' then return; end if;
  if auth.uid() is null then day_limit := 2000; end if;
  if (select count(*) from app_errors
      where user_id is not distinct from auth.uid() and created_at > now() - interval '1 day') >= day_limit then
    return;
  end if;
  -- Only keep the shop if this login really belongs to it.
  if p_shop_id is not null and auth.uid() is not null and is_shop_member(p_shop_id) then
    shop := p_shop_id;
  end if;
  insert into app_errors (happened_at, shop_id, user_id, kind, message, stack, app_version, page, user_agent, times)
  values (
    least(p_happened_at, now()), shop, auth.uid(),
    left(coalesce(nullif(p_kind, ''), 'error'), 20), left(p_message, 1000), left(p_stack, 4000),
    left(p_app_version, 60), left(p_page, 200), left(p_user_agent, 300),
    greatest(1, least(coalesce(p_times, 1), 10000))
  );
  delete from app_errors where created_at < now() - interval '60 days';
end;
$$;
revoke all on function public.report_app_error(text, text, text, text, text, text, uuid, timestamptz, integer) from public;
grant execute on function public.report_app_error(text, text, text, text, text, text, uuid, timestamptz, integer) to anon, authenticated;

-- The admin page: the errors of the last few days, newest first, with the
-- shop's name.
create function public.admin_app_errors(p_days integer default 7)
returns table (
  id uuid, created_at timestamptz, happened_at timestamptz, shop_id uuid, shop_name text,
  kind text, message text, stack text, app_version text, page text, user_agent text, times integer
)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not is_app_admin() then
    raise exception 'Only the MarketPro admin can do this';
  end if;
  return query
    select e.id, e.created_at, e.happened_at, e.shop_id, s.name, e.kind, e.message, e.stack,
           e.app_version, e.page, e.user_agent, e.times
    from app_errors e
    left join shops s on s.id = e.shop_id
    where e.created_at > now() - make_interval(days => greatest(1, least(p_days, 60)))
    order by e.created_at desc
    limit 500;
end;
$$;
revoke all on function public.admin_app_errors(integer) from public, anon;
grant execute on function public.admin_app_errors(integer) to authenticated;

-- ===== 20270107000000_receipts.sql =====
-- Receipts (More → Receipts). Run it after the other migrations, the same way
-- (SQL editor → paste → Run). Run it BEFORE the new app version goes live:
-- the new app sends this column, and without it the shop's settings can't go up.
--
-- One small JSON text on the shop, e.g.
--   {"on":true,"printer":true,"startOn":"print","paper":58,"phone":"063 444 1234","footer":"Thank you!"}
-- Empty means receipts are off (every shop starts that way).
alter table public.shops add column if not exists receipt text;
alter table public.shops drop constraint if exists shops_receipt_small;
alter table public.shops add constraint shops_receipt_small check (receipt is null or length(receipt) < 2000);

-- ===== 20270108000000_restaurant_costs.sql =====
-- Restaurant costs (Report → Add a cost, More → Cost types / Monthly costs).
-- Run it after the other migrations, the same way (SQL editor → paste → Run).
-- Run it BEFORE the new app version goes live: the new app sends these
-- columns, and without them its costs can't go up.
-- Safe to run again (if you ran an earlier copy of this file, run this one too).

-- 1. Each cost keeps its details: the type, "4 kg × 12,000", who was paid
--    and a small photo of the receipt.
alter table public.expenses add column if not exists type       text;
alter table public.expenses add column if not exists qty        numeric(12, 4);
alter table public.expenses add column if not exists unit_price integer;
alter table public.expenses add column if not exists paid_to    text;
alter table public.expenses add column if not exists photo      text;
--    When a cost that was owed got paid (the money left the drawer that day).
alter table public.expenses add column if not exists paid_at    timestamptz;
alter table public.expenses drop constraint if exists expenses_photo_small;
alter table public.expenses add constraint expenses_photo_small check (photo is null or length(photo) < 300000);
alter table public.expenses drop constraint if exists expenses_text_small;
alter table public.expenses add constraint expenses_text_small
  check (coalesce(length(type), 0) < 80 and coalesce(length(paid_to), 0) < 200 and coalesce(length(note), 0) < 500);

-- 2. The cost types: the owner's own (camel meat, generator fuel ...) and
--    changes to the ready-made ones (Rent: 900,000 a month), as JSON on the
--    shop. Only the owner's phones get this column (powersync/sync-config.yaml).
alter table public.shops add column if not exists cost_types text;
alter table public.shops drop constraint if exists shops_cost_types_small;
alter table public.shops add constraint shops_cost_types_small check (cost_types is null or length(cost_types) < 20000);

-- 3. Like buying prices and PINs, the cost types (salaries, rent) stay hidden
--    from workers outside the app too. The app never reads shops straight from
--    Supabase (PowerSync brings them, with powersync_role), so logged-in users
--    may read every shop column except cost_types.
--    A column added to shops later needs its own "grant select (...)".
revoke select on public.shops from authenticated;
do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'shops' and column_name <> 'cost_types';
  execute format('grant select (%s) on public.shops to authenticated', cols);
end $$;

-- 4. The costs themselves (salaries, rent, who was paid, receipts) are read by
--    the owner only. A worker's phone gets just the amount and time of costs
--    paid in cash, through PowerSync (powersync/sync-config.yaml).
drop policy if exists "members read expenses" on public.expenses;
drop policy if exists "owner reads expenses" on public.expenses;
create policy "owner reads expenses" on public.expenses
  for select using (public.is_shop_owner(shop_id));

-- 5. What is sold is kept to 8 decimals (stock stays at 4). "10,000 of the
--    30,000 plate" is a third of it: kept as 0.3333 it came to 9,999.
alter table public.sale_items  alter column qty type numeric(16, 8);
alter table public.order_items alter column qty type numeric(16, 8);

-- ===== 20270109000000_shared_barcode_names.sql =====
-- Barcode names shared between shops. Run it after the other migrations, the
-- same way (SQL editor → paste → Run). Safe to run twice.
-- PowerSync needs no change for this one.
--
-- When one shop saves a product with a barcode, other shops that scan the same
-- barcode get its NAME filled in. Only the barcode and the name are shared:
-- never the shop, its prices, stock, sales or photos.
--
--  - Two shops use different names: the name most shops use wins, then the oldest.
--  - A shop renames or deletes its product: the shared name follows.
--  - Barcodes a shop made up itself, or that a scale prints, are not shared.
--  - The MarketPro admin can correct or hide a name (admin page → Barcode names).

-- One row per barcode. The barcode is written with 14 digits (zeros in front),
-- because scanners read the same packet as 12 or as 13 digits.
create table if not exists public.shared_barcodes (
  barcode    text primary key,
  name       text,                          -- what the shops call it (empty: no shop has it now)
  shops      integer not null default 0,    -- how many shops use that name
  fixed_name text,                          -- the admin's own name for it, wins over the shops'
  hidden     boolean not null default false,-- the admin took it off the list
  changed_at timestamptz not null default clock_timestamp()
);
create index if not exists shared_barcodes_changed_idx on public.shared_barcodes (changed_at, barcode);
create index if not exists products_barcode_idx on public.products (barcode) where barcode is not null;

-- Nobody reads or writes the table directly: phones use shared_barcode_names(),
-- the admin uses the admin_ functions. No policies on purpose.
alter table public.shared_barcodes enable row level security;
revoke all on public.shared_barcodes from anon, authenticated;

-- A real product barcode as 14 digits, or null when it must not be shared: the
-- wrong length, a wrong check digit (typed or made up), or a number range that
-- is for use inside one shop (own labels, scales, coupons).
-- src/lib/barcodeNames.ts has the same rules (sharedBarcodeKey).
create or replace function public.shared_barcode_key(p_code text)
returns text
language plpgsql immutable set search_path = public
as $$
declare
  code text := btrim(coalesce(p_code, ''));
  key  text;
  total integer := 0;
begin
  if code !~ '^([0-9]{8}|[0-9]{12,14})$' then return null; end if;
  key := lpad(code, 14, '0');
  for i in 1..14 loop
    total := total + substr(key, i, 1)::integer * (case when i % 2 = 1 then 3 else 1 end);
  end loop;
  if total % 10 <> 0 or key ~ '^0+$' then return null; end if;
  if length(code) = 8 then
    if code ~ '^[02]' then return null; end if;
  elsif substr(key, 2) ~ '^(02|04|05|2|98|99)' then
    return null;
  end if;
  return key;
end;
$$;

-- Works out the shared name of one barcode again, from the products of all shops.
create or replace function public.refresh_shared_barcode(p_key text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  best_name text;
  best_shops integer;
begin
  -- Take the row first, so two shops saving at once are counted one after the other.
  insert into shared_barcodes (barcode) values (p_key) on conflict (barcode) do nothing;
  perform 1 from shared_barcodes where barcode = p_key for update;

  select (array_agg(n.name order by n.created_at, n.name))[1], count(distinct n.shop_id)
    into best_name, best_shops
  from (
    select regexp_replace(btrim(p.name), '\s+', ' ', 'g') as name, p.shop_id, p.created_at
    from products p
    where p.archived_at is null
      -- the ways a scanner can write this barcode
      and p.barcode in (p_key, right(p_key, 13), right(p_key, 12), right(p_key, 8))
      and shared_barcode_key(p.barcode) = p_key
  ) n
  where length(n.name) between 2 and 60
    and n.name ~ '[^0-9[:space:][:punct:]]'       -- has a letter
    and n.name !~* '[0-9]{7}|https?:|www\.|@'     -- not a phone number, link or email
  group by lower(n.name)
  order by count(distinct n.shop_id) desc, min(n.created_at), lower(n.name)
  limit 1;

  update shared_barcodes
  set changed_at = case when name is distinct from best_name then clock_timestamp() else changed_at end,
      name = best_name,
      shops = coalesce(best_shops, 0)
  where barcode = p_key;
end;
$$;
revoke all on function public.refresh_shared_barcode(text) from public, anon, authenticated;

-- Runs by itself when a shop adds, renames or deletes a product with a barcode.
create or replace function public.products_share_barcode()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  old_key text;
  new_key text;
begin
  if tg_op <> 'INSERT' then old_key := shared_barcode_key(old.barcode); end if;
  if tg_op <> 'DELETE' then new_key := shared_barcode_key(new.barcode); end if;
  if new_key is not null then perform refresh_shared_barcode(new_key); end if;
  if old_key is not null and old_key is distinct from new_key then perform refresh_shared_barcode(old_key); end if;
  return null;
exception when others then
  -- The shared list must never stop a shop from saving its own product.
  raise warning 'shared barcode not updated: %', sqlerrm;
  return null;
end;
$$;
revoke all on function public.products_share_barcode() from public, anon, authenticated;

drop trigger if exists products_share_barcode_new on public.products;
create trigger products_share_barcode_new
  after insert on public.products
  for each row when (new.barcode is not null)
  execute function public.products_share_barcode();
drop trigger if exists products_share_barcode_edit on public.products;
create trigger products_share_barcode_edit
  after update of name, barcode, archived_at on public.products
  for each row when (
    (old.barcode is not null or new.barcode is not null)
    and (old.name, old.barcode, old.archived_at) is distinct from (new.name, new.barcode, new.archived_at)
  )
  execute function public.products_share_barcode();
drop trigger if exists products_share_barcode_gone on public.products;
create trigger products_share_barcode_gone
  after delete on public.products
  for each row when (old.barcode is not null)
  execute function public.products_share_barcode();

-- What a phone downloads: the names changed since the last one it has, oldest
-- change first, 1,000 at a time. An empty name means: take it off the phone.
-- (The last 30 seconds wait for the next time, so a change still being saved
-- can't be skipped.)
create or replace function public.shared_barcode_names(p_since timestamptz default null, p_after text default '')
returns table (barcode text, name text, changed_at timestamptz)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not exists (select 1 from shop_members m where m.user_id = auth.uid()) then
    raise exception 'Not a member of a shop' using errcode = '42501';
  end if;
  return query
    select b.barcode, case when b.hidden then null else coalesce(b.fixed_name, b.name) end, b.changed_at
    from shared_barcodes b
    where (b.changed_at, b.barcode) > (coalesce(p_since, '-infinity'::timestamptz), coalesce(p_after, ''))
      and b.changed_at < now() - interval '30 seconds'
    order by b.changed_at, b.barcode
    limit 1000;
end;
$$;
revoke all on function public.shared_barcode_names(timestamptz, text) from public, anon;
grant execute on function public.shared_barcode_names(timestamptz, text) to authenticated;

-- The admin page: the newest names, or the ones that match a search.
create or replace function public.admin_barcode_names(p_search text default '')
returns table (barcode text, name text, shop_name text, shops integer, fixed boolean, hidden boolean, changed_at timestamptz)
language plpgsql stable security definer set search_path = public
as $$
declare
  word text := lower(btrim(coalesce(p_search, '')));
begin
  if not is_app_admin() then
    raise exception 'Only the MarketPro admin can do this';
  end if;
  return query
    select b.barcode, coalesce(b.fixed_name, b.name), b.name, b.shops, b.fixed_name is not null, b.hidden, b.changed_at
    from shared_barcodes b
    where coalesce(b.fixed_name, b.name) is not null
      and (word = '' or strpos(lower(coalesce(b.fixed_name, '') || ' ' || coalesce(b.name, '')), word) > 0
           or strpos(b.barcode, word) > 0)
    order by b.changed_at desc, b.barcode
    limit 50;
end;
$$;
revoke all on function public.admin_barcode_names(text) from public, anon;
grant execute on function public.admin_barcode_names(text) to authenticated;

-- The admin corrects a name (an empty p_name goes back to the shops' name),
-- hides it from every shop, or shows it again. The shops' own products stay
-- as they are.
create or replace function public.admin_set_barcode_name(p_barcode text, p_name text, p_hidden boolean)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not is_app_admin() then
    raise exception 'Only the MarketPro admin can do this';
  end if;
  update shared_barcodes
  set fixed_name = nullif(left(btrim(coalesce(p_name, '')), 60), ''),
      hidden = coalesce(p_hidden, false),
      changed_at = clock_timestamp()
  where barcode = p_barcode;
end;
$$;
revoke all on function public.admin_set_barcode_name(text, text, boolean) from public, anon;
grant execute on function public.admin_set_barcode_name(text, text, boolean) to authenticated;

-- Start with the barcodes shops have already saved.
do $$
declare
  k text;
begin
  for k in
    select distinct shared_barcode_key(p.barcode) from products p
    where p.barcode is not null and p.archived_at is null and shared_barcode_key(p.barcode) is not null
  loop
    perform refresh_shared_barcode(k);
  end loop;
end;
$$;

-- ===== 20270110000000_cancel_sales.sql =====
-- Cancel a wrong sale, or take items back (Report → tap a sale).
-- Run it after the other migrations, the same way (SQL editor → paste → Run).
-- Run it BEFORE the new app version goes live: without these columns a
-- cancelled sale can't go up. Safe to run again. PowerSync needs no change.

-- 1. A cancelled sale is never deleted or changed. A second row is added that
--    takes it back: the same amounts, below zero, pointing at the first sale.
--    So every report adds up by itself, and the days before stay as they were.
alter table public.sales add column if not exists returns_sale_id uuid references public.sales (id) on delete cascade;
alter table public.sales add column if not exists return_reason text;   -- 'mistake', 'returned' or 'broken'
alter table public.sales add column if not exists return_all integer;   -- 1 = nothing of the sale is left
alter table public.sales add column if not exists returned_by uuid references public.staff (id) on delete set null;
create index if not exists sales_returns_idx on public.sales (returns_sale_id);

--    A cashier asks the owner to cancel: when, why, who, and the answer.
alter table public.sales add column if not exists cancel_asked_at timestamptz;
alter table public.sales add column if not exists cancel_note text;
alter table public.sales add column if not exists cancel_asked_by uuid references public.staff (id) on delete set null;
alter table public.sales add column if not exists cancel_answer text;   -- 'yes' or 'no'

alter table public.sales drop constraint if exists sales_total_check;
alter table public.sales add constraint sales_total_check
  check (case when returns_sale_id is null then total >= 0 else total <= 0 end);
alter table public.sales drop constraint if exists sales_return_check;
alter table public.sales add constraint sales_return_check check (
  (returns_sale_id is null) = (return_reason is null)
  and (return_reason is null or return_reason in ('mistake', 'returned', 'broken'))
  and (cancel_answer is null or cancel_answer in ('yes', 'no'))
  and coalesce(length(cancel_note), 0) < 500
);
alter table public.sale_items drop constraint if exists sale_items_qty_check;
alter table public.sale_items add constraint sale_items_qty_check check (qty <> 0);

-- 2. Only the owner takes a sale back. A worker's login may only ask.
create or replace function public.only_owner_cancels_sales()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  worker boolean := auth.uid() is not null and not public.is_shop_owner(new.shop_id);
begin
  if tg_op = 'INSERT' then
    if new.returns_sale_id is not null then
      if worker then
        raise exception 'Only the owner can cancel a sale' using errcode = '42501';
      end if;
      if not exists (select 1 from sales where id = new.returns_sale_id and shop_id = new.shop_id and returns_sale_id is null) then
        raise exception 'This row points at another shop''s data' using errcode = '42501';
      end if;
    end if;
    return new;
  end if;

  if new.returns_sale_id is distinct from old.returns_sale_id then
    raise exception 'A cancelled sale can''t be moved to another sale' using errcode = '42501';
  end if;
  if worker then
    if (to_jsonb(new) - array['cancel_asked_at', 'cancel_note', 'cancel_asked_by', 'cancel_answer'])
         is distinct from (to_jsonb(old) - array['cancel_asked_at', 'cancel_note', 'cancel_asked_by', 'cancel_answer'])
       or (new.cancel_answer is distinct from old.cancel_answer and new.cancel_answer is not null) then
      raise exception 'Only the owner can change a sale' using errcode = '42501';
    end if;
    -- Always asked in their own name.
    new.cancel_asked_by := (
      select id from staff
      where shop_id = new.shop_id and user_id = auth.uid()
      order by removed_at is not null, created_at desc
      limit 1
    );
  end if;
  return new;
end;
$$;
drop trigger if exists sales_only_owner_cancels on public.sales;
create trigger sales_only_owner_cancels before insert or update on public.sales
  for each row execute function public.only_owner_cancels_sales();

drop policy if exists "workers ask to cancel" on public.sales;
create policy "workers ask to cancel" on public.sales
  for update using (public.is_shop_member(shop_id)) with check (public.is_shop_member(shop_id));

-- 3. Items below zero only belong to a cancelled sale (which only the owner
--    can add), and a cancelled sale has no items above zero.
create or replace function public.returned_items_match_sale()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  is_return boolean;
begin
  select returns_sale_id is not null into is_return from sales where id = new.sale_id;
  if (new.qty < 0) is distinct from coalesce(is_return, false)
     or (new.qty < 0 and auth.uid() is not null and not public.is_shop_owner(new.shop_id)) then
    raise exception 'Only the owner can cancel a sale' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists sale_items_match_sale on public.sale_items;
create trigger sale_items_match_sale before insert or update on public.sale_items
  for each row execute function public.returned_items_match_sale();

--    An item taken back keeps the buying price of its sale. When that was
--    unknown it stays unknown: today's price would change the profit.
create or replace function public.fill_unit_cost()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.qty < 0 then
    return new;
  end if;
  if new.unit_cost is null
     or (auth.uid() is not null and not public.is_shop_owner(new.shop_id)) then
    select cost_price into new.unit_cost from products where id = new.product_id and shop_id = new.shop_id;
  end if;
  return new;
end;
$$;

-- ===== 20270111000000_sell_by_litre.sql =====
-- Sell by the litre (fresh milk in a meat shop).
-- Run it after the other migrations, the same way (SQL editor → paste → Run).
-- Run it BEFORE the new app version goes live: without it, a product sold by
-- the litre can't go online. Safe to run again. PowerSync needs no change.
-- It only allows one more word in products.unit; no product changes.

alter table public.products drop constraint if exists products_unit_check;
alter table public.products add constraint products_unit_check check (unit in ('piece', 'kg', 'metre', 'yard', 'litre'));

-- ===== 20270112000000_cash_and_mobile_together.sql =====
-- One bill paid partly in cash and partly by mobile money (Checkout → Cash and
-- mobile money together).
-- Run it after the other migrations, the same way (SQL editor → paste → Run).
-- Run it BEFORE the new app version goes live: without these columns a sale
-- paid both ways can't go up. Safe to run again. PowerSync needs no change.

-- The mobile money part of the sale: how ('momo', 'zaad' ...) and how much of
-- the shop's money. paid_by is then 'cash', for the rest. Empty for a sale paid
-- one way. On a row that takes a sale back: the part given back by phone, below zero.
alter table public.sales add column if not exists mobile_by text;
alter table public.sales add column if not exists mobile_amount integer;

alter table public.sales drop constraint if exists sales_mobile_check;
alter table public.sales add constraint sales_mobile_check check (
  (mobile_by is null) = (mobile_amount is null)
  and (mobile_by is null or (
    paid_by = 'cash' and mobile_by ~ '^[a-z]{2,20}$' and mobile_by <> 'cash'
    and case when returns_sale_id is null then mobile_amount >= 0 else mobile_amount <= 0 end
  ))
);

-- ===== 20270113000000_join_clients.sql =====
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

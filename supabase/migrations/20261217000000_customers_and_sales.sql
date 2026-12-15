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

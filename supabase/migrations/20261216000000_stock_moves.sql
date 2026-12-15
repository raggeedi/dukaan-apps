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

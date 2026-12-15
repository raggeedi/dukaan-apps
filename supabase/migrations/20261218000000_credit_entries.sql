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

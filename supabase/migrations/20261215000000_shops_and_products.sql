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

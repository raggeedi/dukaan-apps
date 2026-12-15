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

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

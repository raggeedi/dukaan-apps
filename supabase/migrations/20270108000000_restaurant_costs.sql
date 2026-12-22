-- Restaurant costs (Report → Add a cost, More → Cost types / Monthly costs).
-- Run it after the other migrations, the same way (SQL editor → paste → Run).
-- Run it BEFORE the new app version goes live: the new app sends these
-- columns, and without them its costs can't go up.

-- 1. Each cost keeps its details: the type, "4 kg × 12,000", who was paid
--    and a small photo of the receipt.
alter table public.expenses add column if not exists type       text;
alter table public.expenses add column if not exists qty        numeric(12, 4);
alter table public.expenses add column if not exists unit_price integer;
alter table public.expenses add column if not exists paid_to    text;
alter table public.expenses add column if not exists photo      text;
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

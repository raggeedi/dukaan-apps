-- FIX: login error 'column "removed_at" does not exist' (21 December 2026)
--
-- Paste ALL of this into Supabase → SQL Editor → New query → Run. Once.
-- It is safe to run even if some of these steps already ran before: every
-- step first checks what is there. It does the work of these migrations:
--   20270101 keep_removed_staff      (staff.removed_at — the login needs it)
--   20270102 security_audit
--   20270103 pay_later_orders        (the one that stopped at "label")
--   20270104 security_checks_2
--   20270105 closed_orders_stay_closed
--   20270106 error_reports
-- If any step fails, nothing at all is changed (it all runs as one).
-- The last part prints a check: every line should say ok.

begin;

-- ===== 20270101 keep_removed_staff =====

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

-- ===== 20270102 security_audit =====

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
drop policy if exists "owner edits customers" on public.customers;
create policy "owner edits customers" on public.customers
  for update using (public.is_shop_owner(shop_id));

-- ===== 20270103 pay_later_orders =====

alter table public.orders add column if not exists label text;
alter table public.orders add column if not exists cancel_note text;

-- 2. Rice, pasta and meat are sold by ¼, ½ and ¾ plate, like sale lines.
alter table public.order_items alter column qty type numeric(12, 4);

-- 3. A dish taken off an order is kept, crossed out, with the reason:
--      'changed' the customer changed his mind (not made yet)
--      'left'    the customer left before it came
--      'mistake' the waiter wrote it by mistake
--      'cooked'  it was cooked but not eaten: the owner sees it as food lost
alter table public.order_items add column if not exists removed_at timestamptz;
alter table public.order_items add column if not exists removed_reason text
  check (removed_reason in ('changed', 'left', 'mistake', 'cooked'));
alter table public.order_items add column if not exists removed_by uuid references public.staff (id) on delete set null;
alter table public.order_items drop constraint if exists order_items_removed_has_reason;
alter table public.order_items add constraint order_items_removed_has_reason
  check ((removed_at is null) = (removed_reason is null));

-- 4. A paid or cancelled order can't be changed any more, so nobody can take
--    a dish off a bill after the money was taken. This is for workers:
--    the owner may still change them (changing the shop's money, Clear all).
create or replace function public.closed_orders_stay_closed()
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
drop trigger if exists order_items_only_while_open on public.order_items;
create trigger order_items_only_while_open
  before insert or update or delete on public.order_items
  for each row execute function public.closed_orders_stay_closed();

-- ===== 20270104 security_checks_2 =====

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

-- ===== 20270105 closed_orders_stay_closed =====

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

-- ===== 20270106 error_reports =====

create table if not exists public.app_errors (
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
create index if not exists app_errors_created_idx on public.app_errors (created_at desc);
create index if not exists app_errors_user_day_idx on public.app_errors (user_id, created_at);

-- Nobody reads or writes the table directly: phones use report_app_error(),
-- the admin uses admin_app_errors(). No policies on purpose.
alter table public.app_errors enable row level security;
revoke all on public.app_errors from anon, authenticated;

-- A phone sends one error. Anyone may call it (a phone that is not logged in
-- crashes too), so it keeps each field short, takes at most 100 reports a day
-- from one login and 2,000 a day from phones that are not logged in, and
-- throws away reports older than 60 days.
create or replace function public.report_app_error(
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
create or replace function public.admin_app_errors(p_days integer default 7)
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

commit;

-- ===== Check: every line should say ok =====
select what, case when there then 'ok' else 'MISSING' end as result from (values
  ('staff.removed_at',            exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'staff'       and column_name = 'removed_at')),
  ('orders.label',                exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'orders'      and column_name = 'label')),
  ('orders.cancel_note',          exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'orders'      and column_name = 'cancel_note')),
  ('order_items.removed_at',      exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'order_items' and column_name = 'removed_at')),
  ('order_items.removed_reason',  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'order_items' and column_name = 'removed_reason')),
  ('order_items.removed_by',      exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'order_items' and column_name = 'removed_by')),
  ('app_errors table',            to_regclass('public.app_errors') is not null),
  ('report_app_error()',          to_regprocedure('public.report_app_error(text, text, text, text, text, text, uuid, timestamptz, integer)') is not null)
) as checks(what, there);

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

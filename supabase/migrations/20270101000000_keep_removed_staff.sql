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

-- Security audit (December 2026). Run it after the other migrations, the same
-- way (SQL editor → paste → Run). The app needs no change for it: it never does
-- what is refused here, only a tampered phone or a direct API call could.

-- 1. Joining a shop as a worker needs a CONFIRMED email.
--    Before, someone who knew a worker's email could make an account with it
--    and, if email confirmation was off or not finished, join the shop as that
--    worker. Now the login's email must have been confirmed (the link in the
--    email was tapped). Keep "Confirm email" switched on in Supabase:
--    Authentication → Sign In / Providers → Email → Confirm email.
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
create policy "owner edits customers" on public.customers
  for update using (public.is_shop_owner(shop_id));

-- Ninth migration: remember who made each sale, credit entry and stock change,
-- for the "Sales by staff" card in Report. Empty (null) for older rows.

alter table public.sales          add column staff_id uuid references public.staff (id) on delete set null;
alter table public.credit_entries add column staff_id uuid references public.staff (id) on delete set null;
alter table public.stock_moves    add column staff_id uuid references public.staff (id) on delete set null;

-- A worker logged in on their own phone can only write rows as themselves:
-- whatever staff_id their phone sends, it is set to their own staff row.
-- (The owner's phone may be shared, so there the person picked under
-- "Switch user" is kept.)
create function public.stamp_worker_staff_id()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_shop_owner(new.shop_id) then
    new.staff_id := (select id from staff where shop_id = new.shop_id and user_id = auth.uid() limit 1);
  end if;
  return new;
end;
$$;

create trigger sales_stamp_staff before insert on public.sales
  for each row execute function public.stamp_worker_staff_id();
create trigger credit_entries_stamp_staff before insert on public.credit_entries
  for each row execute function public.stamp_worker_staff_id();
create trigger stock_moves_stamp_staff before insert on public.stock_moves
  for each row execute function public.stamp_worker_staff_id();

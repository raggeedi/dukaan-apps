-- Deep check (20 December 2026). Run it after the other migrations, the same
-- way (SQL editor → paste → Run). The app needs no change for it: it never
-- does what is refused here, only a tampered phone or a direct API call with a
-- worker's login could.

-- A paid or cancelled order stays closed, for workers.
-- The pay-later migration already stops a worker from changing the dishes of
-- a closed order. But the order row itself could still be changed: a worker's
-- login could set a paid order back to 'open', then take dishes off the bill
-- after the money was taken (or change the table, the note, the sale it points
-- to). Now a worker can only change an order while it is open. The owner may
-- still change closed orders (changing the shop's money, Clear all).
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

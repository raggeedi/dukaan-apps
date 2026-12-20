-- Pay later: a restaurant customer often pays only when the food has come.
-- The waiter saves the order ("Table 4", "blue shirt"), can change it until
-- it is paid, and every dish taken off keeps who took it off and why, so the
-- owner sees it on the Report. Run it after the other migrations, the same
-- way (SQL editor → paste → Run).

-- 1. Who the order is for: a table number or a few words ("blue shirt").
--    And a note when the whole order is cancelled ("waited too long").
alter table public.orders add column label text;
alter table public.orders add column cancel_note text;

-- 2. Rice, pasta and meat are sold by ¼, ½ and ¾ plate, like sale lines.
alter table public.order_items alter column qty type numeric(12, 4);

-- 3. A dish taken off an order is kept, crossed out, with the reason:
--      'changed' the customer changed his mind (not made yet)
--      'left'    the customer left before it came
--      'mistake' the waiter wrote it by mistake
--      'cooked'  it was cooked but not eaten: the owner sees it as food lost
alter table public.order_items add column removed_at timestamptz;
alter table public.order_items add column removed_reason text
  check (removed_reason in ('changed', 'left', 'mistake', 'cooked'));
alter table public.order_items add column removed_by uuid references public.staff (id) on delete set null;
alter table public.order_items add constraint order_items_removed_has_reason
  check ((removed_at is null) = (removed_reason is null));

-- 4. A paid or cancelled order can't be changed any more, so nobody can take
--    a dish off a bill after the money was taken. This is for workers:
--    the owner may still change them (changing the shop's money, Clear all).
create function public.closed_orders_stay_closed()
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
create trigger order_items_only_while_open
  before insert or update or delete on public.order_items
  for each row execute function public.closed_orders_stay_closed();

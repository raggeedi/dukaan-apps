-- Cancel a wrong sale, or take items back (Report → tap a sale).
-- Run it after the other migrations, the same way (SQL editor → paste → Run).
-- Run it BEFORE the new app version goes live: without these columns a
-- cancelled sale can't go up. Safe to run again. PowerSync needs no change.

-- 1. A cancelled sale is never deleted or changed. A second row is added that
--    takes it back: the same amounts, below zero, pointing at the first sale.
--    So every report adds up by itself, and the days before stay as they were.
alter table public.sales add column if not exists returns_sale_id uuid references public.sales (id) on delete cascade;
alter table public.sales add column if not exists return_reason text;   -- 'mistake', 'returned' or 'broken'
alter table public.sales add column if not exists return_all integer;   -- 1 = nothing of the sale is left
alter table public.sales add column if not exists returned_by uuid references public.staff (id) on delete set null;
create index if not exists sales_returns_idx on public.sales (returns_sale_id);

--    A cashier asks the owner to cancel: when, why, who, and the answer.
alter table public.sales add column if not exists cancel_asked_at timestamptz;
alter table public.sales add column if not exists cancel_note text;
alter table public.sales add column if not exists cancel_asked_by uuid references public.staff (id) on delete set null;
alter table public.sales add column if not exists cancel_answer text;   -- 'yes' or 'no'

alter table public.sales drop constraint if exists sales_total_check;
alter table public.sales add constraint sales_total_check
  check (case when returns_sale_id is null then total >= 0 else total <= 0 end);
alter table public.sales drop constraint if exists sales_return_check;
alter table public.sales add constraint sales_return_check check (
  (returns_sale_id is null) = (return_reason is null)
  and (return_reason is null or return_reason in ('mistake', 'returned', 'broken'))
  and (cancel_answer is null or cancel_answer in ('yes', 'no'))
  and coalesce(length(cancel_note), 0) < 500
);
alter table public.sale_items drop constraint if exists sale_items_qty_check;
alter table public.sale_items add constraint sale_items_qty_check check (qty <> 0);

-- 2. Only the owner takes a sale back. A worker's login may only ask.
create or replace function public.only_owner_cancels_sales()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  worker boolean := auth.uid() is not null and not public.is_shop_owner(new.shop_id);
begin
  if tg_op = 'INSERT' then
    if new.returns_sale_id is not null then
      if worker then
        raise exception 'Only the owner can cancel a sale' using errcode = '42501';
      end if;
      if not exists (select 1 from sales where id = new.returns_sale_id and shop_id = new.shop_id and returns_sale_id is null) then
        raise exception 'This row points at another shop''s data' using errcode = '42501';
      end if;
    end if;
    return new;
  end if;

  if new.returns_sale_id is distinct from old.returns_sale_id then
    raise exception 'A cancelled sale can''t be moved to another sale' using errcode = '42501';
  end if;
  if worker then
    if (to_jsonb(new) - array['cancel_asked_at', 'cancel_note', 'cancel_asked_by', 'cancel_answer'])
         is distinct from (to_jsonb(old) - array['cancel_asked_at', 'cancel_note', 'cancel_asked_by', 'cancel_answer'])
       or (new.cancel_answer is distinct from old.cancel_answer and new.cancel_answer is not null) then
      raise exception 'Only the owner can change a sale' using errcode = '42501';
    end if;
    -- Always asked in their own name.
    new.cancel_asked_by := (
      select id from staff
      where shop_id = new.shop_id and user_id = auth.uid()
      order by removed_at is not null, created_at desc
      limit 1
    );
  end if;
  return new;
end;
$$;
drop trigger if exists sales_only_owner_cancels on public.sales;
create trigger sales_only_owner_cancels before insert or update on public.sales
  for each row execute function public.only_owner_cancels_sales();

drop policy if exists "workers ask to cancel" on public.sales;
create policy "workers ask to cancel" on public.sales
  for update using (public.is_shop_member(shop_id)) with check (public.is_shop_member(shop_id));

-- 3. Items below zero only belong to a cancelled sale (which only the owner
--    can add), and a cancelled sale has no items above zero.
create or replace function public.returned_items_match_sale()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  is_return boolean;
begin
  select returns_sale_id is not null into is_return from sales where id = new.sale_id;
  if (new.qty < 0) is distinct from coalesce(is_return, false)
     or (new.qty < 0 and auth.uid() is not null and not public.is_shop_owner(new.shop_id)) then
    raise exception 'Only the owner can cancel a sale' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists sale_items_match_sale on public.sale_items;
create trigger sale_items_match_sale before insert or update on public.sale_items
  for each row execute function public.returned_items_match_sale();

--    An item taken back keeps the buying price of its sale. When that was
--    unknown it stays unknown: today's price would change the profit.
create or replace function public.fill_unit_cost()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.qty < 0 then
    return new;
  end if;
  if new.unit_cost is null
     or (auth.uid() is not null and not public.is_shop_owner(new.shop_id)) then
    select cost_price into new.unit_cost from products where id = new.product_id and shop_id = new.shop_id;
  end if;
  return new;
end;
$$;

-- One bill paid partly in cash and partly by mobile money (Checkout → Cash and
-- mobile money together).
-- Run it after the other migrations, the same way (SQL editor → paste → Run).
-- Run it BEFORE the new app version goes live: without these columns a sale
-- paid both ways can't go up. Safe to run again. PowerSync needs no change.

-- The mobile money part of the sale: how ('momo', 'zaad' ...) and how much of
-- the shop's money. paid_by is then 'cash', for the rest. Empty for a sale paid
-- one way. On a row that takes a sale back: the part given back by phone, below zero.
alter table public.sales add column if not exists mobile_by text;
alter table public.sales add column if not exists mobile_amount integer;

alter table public.sales drop constraint if exists sales_mobile_check;
alter table public.sales add constraint sales_mobile_check check (
  (mobile_by is null) = (mobile_amount is null)
  and (mobile_by is null or (
    paid_by = 'cash' and mobile_by ~ '^[a-z]{2,20}$' and mobile_by <> 'cash'
    and case when returns_sale_id is null then mobile_amount >= 0 else mobile_amount <= 0 end
  ))
);

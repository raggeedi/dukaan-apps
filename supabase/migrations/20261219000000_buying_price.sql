-- Fifth migration: buying prices, so reports can show profit.

-- What the shop pays for one (optional).
alter table public.products add column cost_price integer check (cost_price >= 0);

-- The buying price at the moment of sale, so old profit stays correct
-- even if the buying price changes later.
alter table public.sale_items add column unit_cost integer check (unit_cost >= 0);

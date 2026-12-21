-- Receipts (More → Receipts). Run it after the other migrations, the same way
-- (SQL editor → paste → Run). Run it BEFORE the new app version goes live:
-- the new app sends this column, and without it the shop's settings can't go up.
--
-- One small JSON text on the shop, e.g.
--   {"on":true,"printer":true,"startOn":"print","paper":58,"phone":"063 444 1234","footer":"Thank you!"}
-- Empty means receipts are off (every shop starts that way).
alter table public.shops add column if not exists receipt text;
alter table public.shops drop constraint if exists shops_receipt_small;
alter table public.shops add constraint shops_receipt_small check (receipt is null or length(receipt) < 2000);

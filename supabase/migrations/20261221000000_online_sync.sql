-- Seventh migration: what online sync needs.

-- 1. Logged-in users may use the tables (Row Level Security above still
--    decides WHICH rows). Supabase usually does this already; this makes sure.
grant select, insert, update, delete on all tables in schema public to authenticated;

-- 2. The owner may delete rows, so "Clear demo data" works online too.
--    Cashiers still can't delete or change sales, stock or the credit book.
create policy "owner deletes products" on public.products
  for delete using (public.is_shop_owner(shop_id));
create policy "owner deletes stock moves" on public.stock_moves
  for delete using (public.is_shop_owner(shop_id));
create policy "owner deletes customers" on public.customers
  for delete using (public.is_shop_owner(shop_id));
create policy "owner deletes sales" on public.sales
  for delete using (public.is_shop_owner(shop_id));
create policy "owner deletes sale items" on public.sale_items
  for delete using (public.is_shop_owner(shop_id));
create policy "owner deletes credit" on public.credit_entries
  for delete using (public.is_shop_owner(shop_id));

-- 3. A "publication" tells Postgres to send every change to PowerSync,
--    which then passes it on to the phones. It must be called "powersync".
create publication powersync for all tables;

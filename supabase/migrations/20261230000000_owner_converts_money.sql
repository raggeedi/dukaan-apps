-- When the owner changes the shop's money (More → Money and payments), every
-- saved amount changes with it: old sales, their items, the credit book and
-- expenses (orders could already be edited). Only the owner may change these
-- rows; cashiers still only add new ones.
create policy "owner edits sales" on public.sales
  for update using (public.is_shop_owner(shop_id));
create policy "owner edits sale items" on public.sale_items
  for update using (public.is_shop_owner(shop_id));
create policy "owner edits credit" on public.credit_entries
  for update using (public.is_shop_owner(shop_id));
create policy "owner edits expenses" on public.expenses
  for update using (public.is_shop_owner(shop_id));

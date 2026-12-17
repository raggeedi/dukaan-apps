-- Eleventh migration: let PowerSync read the tables added by the tenth.
--
-- PowerSync copies every change in the database (the "powersync"
-- publication covers ALL tables). Its login, powersync_role, was only given
-- read access to the tables that existed when it was set up. When the admin
-- approved a shop, PowerSync saw a change in shop_access, could not read
-- that table, and stopped. Every phone then stayed on "Connecting…".

grant select on public.shop_access, public.app_admins to powersync_role;

-- Tables added later get read access straight away, so this can't happen again.
alter default privileges in schema public grant select on tables to powersync_role;

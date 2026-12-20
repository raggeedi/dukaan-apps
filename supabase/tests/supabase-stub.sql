-- A tiny copy of the parts of Supabase our migrations use, so the database
-- tests can run on a plain Postgres (in GitHub Actions, or on a computer).
-- Never run this on the real Supabase project: it already has all of this.

-- The three roles Supabase gives every request, plus PowerSync's login.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'powersync_role') then create role powersync_role nologin bypassrls; end if;
end $$;

-- Supabase keeps pgcrypto in its own "extensions" schema.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;

-- Logins. Supabase's auth.users has many more columns; these are the ones we use.
create schema if not exists auth;
create table if not exists auth.users (
  id                 uuid primary key default gen_random_uuid(),
  email              text,
  encrypted_password text,
  email_confirmed_at timestamptz,
  created_at         timestamptz default now(),
  updated_at         timestamptz default now()
);

-- Who is asking. Supabase reads this from the login token; the tests set it
-- with:  set local request.jwt.claims = '{"sub":"<user id>","email":"..."}'
create or replace function auth.jwt() returns jsonb
language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;

-- Supabase lets the API roles use the public schema, and gives them every
-- new table and function (Row Level Security then decides which rows).
grant usage on schema public to anon, authenticated, service_role, powersync_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

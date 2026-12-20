-- Error reports from phones. Run it after the other migrations, the same way
-- (SQL editor → paste → Run). Free: it uses this Supabase project, no other
-- service.
--
-- When the app crashes on a screen, fails to start, or Supabase refuses a
-- change from a phone, the phone writes down what went wrong and sends it
-- here when it has internet. The MarketPro admin sees the list on the admin
-- page (More → MarketPro shops → Problems from phones).
-- Nothing personal is sent: the error text, the app version, the screen
-- address, the phone's browser, and which shop (if it is an online shop).

create table public.app_errors (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),   -- when it reached us
  happened_at timestamptz,                          -- phone time when it happened
  shop_id     uuid references public.shops (id) on delete set null,
  user_id     uuid,                                 -- the login, if any
  kind        text not null,                        -- 'crash', 'start', 'sync', 'error'
  message     text not null,
  stack       text,
  app_version text,
  page        text,
  user_agent  text,
  times       integer not null default 1            -- same error again on that phone
);
create index app_errors_created_idx on public.app_errors (created_at desc);
create index app_errors_user_day_idx on public.app_errors (user_id, created_at);

-- Nobody reads or writes the table directly: phones use report_app_error(),
-- the admin uses admin_app_errors(). No policies on purpose.
alter table public.app_errors enable row level security;
revoke all on public.app_errors from anon, authenticated;

-- A phone sends one error. Anyone may call it (a phone that is not logged in
-- crashes too), so it keeps each field short, takes at most 100 reports a day
-- from one login and 2,000 a day from phones that are not logged in, and
-- throws away reports older than 60 days.
create function public.report_app_error(
  p_kind text, p_message text, p_stack text, p_app_version text, p_page text,
  p_user_agent text, p_shop_id uuid, p_happened_at timestamptz, p_times integer
)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  shop uuid := null;
  day_limit integer := 100;
begin
  if coalesce(p_message, '') = '' then return; end if;
  if auth.uid() is null then day_limit := 2000; end if;
  if (select count(*) from app_errors
      where user_id is not distinct from auth.uid() and created_at > now() - interval '1 day') >= day_limit then
    return;
  end if;
  -- Only keep the shop if this login really belongs to it.
  if p_shop_id is not null and auth.uid() is not null and is_shop_member(p_shop_id) then
    shop := p_shop_id;
  end if;
  insert into app_errors (happened_at, shop_id, user_id, kind, message, stack, app_version, page, user_agent, times)
  values (
    least(p_happened_at, now()), shop, auth.uid(),
    left(coalesce(nullif(p_kind, ''), 'error'), 20), left(p_message, 1000), left(p_stack, 4000),
    left(p_app_version, 60), left(p_page, 200), left(p_user_agent, 300),
    greatest(1, least(coalesce(p_times, 1), 10000))
  );
  delete from app_errors where created_at < now() - interval '60 days';
end;
$$;
revoke all on function public.report_app_error(text, text, text, text, text, text, uuid, timestamptz, integer) from public;
grant execute on function public.report_app_error(text, text, text, text, text, text, uuid, timestamptz, integer) to anon, authenticated;

-- The admin page: the errors of the last few days, newest first, with the
-- shop's name.
create function public.admin_app_errors(p_days integer default 7)
returns table (
  id uuid, created_at timestamptz, happened_at timestamptz, shop_id uuid, shop_name text,
  kind text, message text, stack text, app_version text, page text, user_agent text, times integer
)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not is_app_admin() then
    raise exception 'Only the MarketPro admin can do this';
  end if;
  return query
    select e.id, e.created_at, e.happened_at, e.shop_id, s.name, e.kind, e.message, e.stack,
           e.app_version, e.page, e.user_agent, e.times
    from app_errors e
    left join shops s on s.id = e.shop_id
    where e.created_at > now() - make_interval(days => greatest(1, least(p_days, 60)))
    order by e.created_at desc
    limit 500;
end;
$$;
revoke all on function public.admin_app_errors(integer) from public, anon;
grant execute on function public.admin_app_errors(integer) to authenticated;

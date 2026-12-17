-- Twelfth migration: the MarketPro admin can give any login a new password.
--
-- For when "Forgot password?" emails don't arrive. On the admin page
-- (More → MarketPro shops → "New password for a login") type the person's
-- email and a new password, then tell them the password on WhatsApp.
-- It also confirms the email, so a new login that never got its
-- "confirm your email" message can log in straight away.

create function public.admin_set_password(p_email text, p_password text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  found_id uuid;
begin
  if not is_app_admin() then
    raise exception 'Only the MarketPro admin can do this';
  end if;
  if length(coalesce(p_password, '')) < 6 then
    raise exception 'The password must have 6 or more letters';
  end if;
  update auth.users
  set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      updated_at = now()
  where lower(email) = lower(trim(p_email))
  returning id into found_id;
  if found_id is null then
    raise exception 'No login has this email yet. The person must make their login in the app first.';
  end if;
end;
$$;

revoke all on function public.admin_set_password(text, text) from public, anon;
grant execute on function public.admin_set_password(text, text) to authenticated;

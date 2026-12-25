begin;
-- Called only by the Pages server after Turnstile verification.
create function public.vortex_public_signup(username text)
returns text language plpgsql security definer set search_path='' as $$
declare
  token text := gen_random_uuid()::text;
begin
  if username is null or username !~ '^[a-z0-9][a-z0-9_-]{2,23}$'
    or username in ('dimension','admin','api','editor','images','index','legal','members','sign-in','sign-up')
    or not dimension_private.password_signup_enabled() then return null; end if;
  insert into dimension_private.member_invite_keys(key_hash,expires_at,label)
    values(dimension_private.invite_key_hash(token),now()+interval '2 minutes','Public registration');
  return public.dimension_prepare_password_signup(username,token);
end;
$$;
revoke all on function public.vortex_public_signup(text) from public,anon,authenticated;
grant execute on function public.vortex_public_signup(text) to service_role;
commit;

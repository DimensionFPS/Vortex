begin;
create function public.vortex_profile_changes()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('published',p.published,'draft',p.draft)
  from dimension_private.member_profiles p
  where p.owner_id=auth.uid() and public.dimension_is_invited();
$$;
revoke all on function public.vortex_profile_changes() from public,anon,authenticated;
grant execute on function public.vortex_profile_changes() to authenticated;
commit;

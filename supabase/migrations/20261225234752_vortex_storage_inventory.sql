begin;

-- Only the existing owner can inspect storage. Never return draft content or auth records.
create function public.vortex_storage_inventory()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or public.dimension_is_owner() is not true then
    raise exception 'Owner access required.' using errcode='42501';
  end if;
  return jsonb_build_object(
    'members', coalesce((select jsonb_agg(jsonb_build_object(
      'id',owner_id,'username',username,'draft',draft->>'background',
      'published',published->>'background') order by username)
      from dimension_private.member_profiles),'[]'::jsonb),
    'legacy',coalesce((select jsonb_agg(rollup) from (
      select owner_id as member,bucket_id as bucket,count(*) as files,
        sum(case when metadata->>'size' ~ '^[0-9]+$' then (metadata->>'size')::bigint else 0 end) as bytes
      from storage.objects
      where bucket_id in ('dimension-avatars','dimension-tracks','dimension-section-photos')
      group by owner_id,bucket_id
    ) rollup),'[]'::jsonb)
  );
end;
$$;
revoke all on function public.vortex_storage_inventory() from public,anon,authenticated;
grant execute on function public.vortex_storage_inventory() to authenticated;

commit;

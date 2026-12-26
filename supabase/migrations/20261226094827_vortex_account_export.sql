begin;

create function public.vortex_account_export()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  summary jsonb;
begin
  if actor is null or public.dimension_is_invited() is not true then
    raise exception 'Sign in with an active account.' using errcode='42501';
  end if;
  summary := public.vortex_community('export');
  return summary || jsonb_build_object(
    'exportedAt', now(),
    'draft', (select draft from dimension_private.member_profiles where owner_id=actor),
    'publishedProfile', (select published from dimension_private.member_profiles where owner_id=actor),
    'achievements', coalesce((select jsonb_agg(jsonb_build_object(
      'award',prize,'earned',earned,'pinned',pinned) order by earned)
      from dimension_private.milestone_awards where member=actor and not revoked),'[]'::jsonb),
    'statsLast30Days', coalesce((select jsonb_agg(jsonb_build_object(
      'date',event_day,'link',nullif(destination,''),'count',count) order by event_day,destination)
      from dimension_private.profile_daily_stats where owner_id=actor
        and event_day >= (now() at time zone 'UTC')::date - 29),'[]'::jsonb),
    'media', coalesce((select jsonb_agg(jsonb_build_object(
      'provider',provider,'category',category,'path',asset) order by provider,asset) from (
        select 'r2' as provider,category,asset from dimension_private.vortex_r2_media where member=actor
        union all
        select 'supabase',bucket_id,name from storage.objects where owner_id=actor::text
          and bucket_id in ('dimension-avatars','dimension-tracks','dimension-section-photos')
        union all
        select 'r2','background',path from (
          select distinct doc->>'background' as path from dimension_private.member_profiles p
          cross join lateral (values(p.draft),(p.published)) as copies(doc) where p.owner_id=actor
        ) backgrounds where path is not null
      ) files),'[]'::jsonb)
  );
end;
$$;
revoke all on function public.vortex_account_export() from public,anon,authenticated;
grant execute on function public.vortex_account_export() to authenticated;
commit;

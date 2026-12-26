begin;

-- Read-only compatibility surface for the existing validators. No synthetic
-- Supabase Storage rows, and no access to this view from the public API.
create view dimension_private.vortex_objects as
  select bucket_id,name,owner_id from storage.objects
  where bucket_id in ('dimension-avatars','dimension-tracks','dimension-section-photos')
  union all
  select case category when 'track' then 'dimension-tracks' when 'photo' then 'dimension-section-photos'
           else 'dimension-avatars' end,asset,uploader::text
  from dimension_private.vortex_r2_media;
revoke all on dimension_private.vortex_objects from public,anon,authenticated;

-- Preserve the actual installed cosmetic/achievement checks and function ACLs.
-- Abort on an unexpected schema instead of applying a partial validator patch.
do $migration$
declare
  item record;
  definition text;
begin
  for item in select * from (values
    ('public.dimension_save_profile(text,jsonb,text)',4),
    ('public.dimension_owner_save_profile(text,boolean,text,jsonb)',1),
    ('dimension_private.clean_music_album(jsonb,uuid,jsonb)',2),
    ('dimension_private.check_section_photo_paths()',1)
  ) as validators(signature,occurrences)
  loop
    definition:=pg_get_functiondef(item.signature::regprocedure);
    if (length(definition)-length(replace(definition,'storage.objects','')))<>item.occurrences*length('storage.objects') then
      raise exception 'Unexpected media validation in %',item.signature;
    end if;
    execute replace(definition,'storage.objects','dimension_private.vortex_objects');
  end loop;
end;
$migration$;

-- Serialize new references with reclamation. A privileged upload for a friend
-- must still belong to that exact profile, even when its uploader is the owner.
create function dimension_private.check_vortex_media()
returns trigger language plpgsql security definer set search_path='' as $$
declare path text;
begin
  for path in
    select distinct ref from (
      select dimension_private.vortex_asset_refs(new.draft) ref
      union all select dimension_private.vortex_asset_refs(new.published)
    ) refs where ref ~ '(^|/)[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-' order by ref
  loop
    perform pg_advisory_xact_lock(hashtextextended(path,8203));
    if not exists(select from dimension_private.vortex_r2_media m where m.asset=path and m.member=new.owner_id) then
      raise exception 'Upload this file for the selected profile before saving.' using errcode='22023';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function dimension_private.check_vortex_media() from public,anon,authenticated;
create trigger check_vortex_media before insert or update of draft,published
on dimension_private.member_profiles for each row execute function dimension_private.check_vortex_media();
commit;

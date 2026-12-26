begin;

-- The Pages deployment holds a random writer credential. Only its SHA-256 fingerprint
-- is provisioned in this private table. No server or storage keys reach a browser.
create table dimension_private.vortex_media_writers (
  label text primary key, fingerprint bytea unique not null, owner_only boolean not null default true
);
create table dimension_private.vortex_r2_media (
  asset text primary key, category text not null check(category in ('track','avatar','photo','cover')),
  member uuid not null references auth.users(id) on delete cascade,
  uploader uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index vortex_media_member on dimension_private.vortex_r2_media(member);
alter table dimension_private.vortex_media_writers enable row level security;
alter table dimension_private.vortex_r2_media enable row level security;
revoke all on dimension_private.vortex_media_writers,dimension_private.vortex_r2_media from public,anon,authenticated;

create function dimension_private.vortex_asset_refs(doc jsonb, visible_only boolean default false)
returns setof text language sql immutable set search_path='' as $$
  select doc->>'avatar' union all select doc->>'track'
  union all select section#>>'{photo,path}' from jsonb_array_elements(case when jsonb_typeof(doc->'sections')='array' then doc->'sections' else '[]'::jsonb end) section
  union all select song->>field from jsonb_array_elements(case when jsonb_typeof(doc#>'{musicAlbum,tracks}')='array' then doc#>'{musicAlbum,tracks}' else '[]'::jsonb end) song
    cross join unnest(array['track','cover']) field
    where not visible_only or doc#>'{musicAlbum,enabled}'='true'::jsonb
$$;
revoke all on function dimension_private.vortex_asset_refs(jsonb,boolean) from public,anon,authenticated;

create function public.vortex_media_target(target uuid default null)
returns uuid language plpgsql stable security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or public.dimension_is_invited() is not true then return null; end if;
  if target is null or target=actor then return actor; end if;
  if public.dimension_is_owner() and exists(select from dimension_private.member_profiles where owner_id=target)
    then return target; end if;
  return null;
end;
$$;

create function public.vortex_media_write(operation text,asset text,writer text,category text default null,target uuid default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  account uuid;
  file_name text;
  owner_access boolean:=public.dimension_is_owner() is true;
begin
  if actor is null or public.dimension_is_invited() is not true or not exists(
    select from dimension_private.vortex_media_writers w
    where w.fingerprint=sha256(convert_to(writer,'UTF8')) and (not w.owner_only or owner_access))
    then raise exception 'Denied' using errcode='42501'; end if;
  if asset is null or length(asset)>90 then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(asset,8203));
  if operation='add' then
    account:=public.vortex_media_target(target);
    if account is null or category is null or category not in ('track','avatar','photo','cover') then return false; end if;
    file_name:=asset;
    if category='photo' then
      if split_part(asset,'/',1)<>account::text then return false; end if;
      file_name:=substr(asset,38);
    end if;
    if file_name !~ '^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[a-f0-9]{4}-[a-f0-9]{12}[.](png|jpg|webp|gif|mp3)$'
      or (category='track')<>(right(file_name,4)='.mp3')
      or (category='cover' and right(file_name,5)<>'.webp') then return false; end if;
    insert into dimension_private.vortex_r2_media(asset,category,member,uploader)
      values($2,$4,account,actor);
    return true;
  elsif operation='remove' then
    if exists(select from dimension_private.member_profiles p
      where $2 in (select dimension_private.vortex_asset_refs(p.draft))
         or $2 in (select dimension_private.vortex_asset_refs(p.published))) then return false; end if;
    delete from dimension_private.vortex_r2_media m where m.asset=$2 and (owner_access or m.member=actor);
    return found;
  end if;
  return false;
end;
$$;

create function public.vortex_media_access(asset text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from dimension_private.vortex_r2_media m
    left join dimension_private.member_profiles p on p.owner_id=m.member
    where m.asset=$1 and (
      (auth.uid() is not null and public.dimension_is_invited() and (m.member=auth.uid() or public.dimension_is_owner()))
      or $1 in (select dimension_private.vortex_asset_refs(p.published,true))));
$$;

create function public.vortex_storage_media_inventory()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare base jsonb:=public.vortex_storage_inventory();
begin
  return base || jsonb_build_object('media',coalesce((select jsonb_agg(jsonb_build_object(
    'asset',m.asset,'kind',m.category,'member',m.member,
    'draft',m.asset in (select dimension_private.vortex_asset_refs(p.draft)),
    'published',m.asset in (select dimension_private.vortex_asset_refs(p.published))))
    from dimension_private.vortex_r2_media m left join dimension_private.member_profiles p on p.owner_id=m.member),'[]'::jsonb));
end;
$$;
revoke all on function public.vortex_media_target(uuid),public.vortex_media_write(text,text,text,text,uuid),
  public.vortex_media_access(text),public.vortex_storage_media_inventory() from public,anon,authenticated;
grant execute on function public.vortex_media_target(uuid),public.vortex_media_write(text,text,text,text,uuid),
  public.vortex_storage_media_inventory() to authenticated;
grant execute on function public.vortex_media_access(text) to anon,authenticated;
commit;

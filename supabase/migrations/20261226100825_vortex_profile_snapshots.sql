begin;

create table dimension_private.profile_snapshots (
  id uuid primary key default gen_random_uuid(),
  member uuid not null references dimension_private.member_profiles(owner_id) on delete cascade,
  label text not null check (char_length(label) between 1 and 60),
  saved_at timestamptz not null default now(),
  profile jsonb not null,
  unique(member,label)
);
alter table dimension_private.profile_snapshots enable row level security;
revoke all on dimension_private.profile_snapshots from public,anon,authenticated;

create function public.vortex_snapshots(action text default 'list', title text default null,
  snapshot_id uuid default null, expected_draft jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  page jsonb;
  saved jsonb;
begin
  if actor is null or public.dimension_is_invited() is not true then
    raise exception 'Sign in with an active account.' using errcode='42501';
  end if;
  if action <> 'list' then
    select published into page from dimension_private.member_profiles where owner_id=actor for update;
    if not found then raise exception 'Save a profile first.' using errcode='22023'; end if;
  end if;
  if action='save' then
    if page is null then raise exception 'Publish a profile before saving a snapshot.' using errcode='22023'; end if;
    if title is null or char_length(btrim(title)) not between 1 and 60 or title !~ '[^[:space:]]' then
      raise exception 'Choose a name of 1 to 60 characters.' using errcode='22023';
    end if;
    if (select count(*) from dimension_private.profile_snapshots where member=actor)>=12 then
      raise exception 'Remove a snapshot first. You can keep up to 12.' using errcode='22023';
    end if;
    insert into dimension_private.profile_snapshots(member,label,profile) values(actor,btrim(title),page)
      on conflict(member,label) do nothing;
    if not found then raise exception 'Choose a different snapshot name.' using errcode='22023'; end if;
  elsif action='restore' then
    select profile into saved from dimension_private.profile_snapshots where member=actor and id=snapshot_id;
    if not found then raise exception 'Snapshot unavailable.' using errcode='22023'; end if;
    if expected_draft is null or expected_draft is distinct from (public.dimension_my_profile()->'draft') then
      raise exception 'Your saved draft changed. Reopen Studio to compare it first.' using errcode='22023';
    end if;
    perform dimension_private.check_cosmetic_access(saved,actor);
    update dimension_private.member_profiles set draft=saved where owner_id=actor;
    delete from dimension_private.profile_preview_links where owner_id=actor;
  elsif action='remove' then
    delete from dimension_private.profile_snapshots where member=actor and id=snapshot_id;
    if not found then raise exception 'Snapshot unavailable.' using errcode='22023'; end if;
  elsif action is distinct from 'list' then
    raise exception 'Unknown snapshot action.' using errcode='22023';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',label,'saved',saved_at)
    order by saved_at desc,id) from dimension_private.profile_snapshots where member=actor),'[]'::jsonb);
end;
$$;

create view dimension_private.snapshot_assets as
  select distinct asset from dimension_private.profile_snapshots s
  cross join lateral (
    select dimension_private.vortex_asset_refs(s.profile) as asset
    union all select s.profile->>'background'
  ) refs where asset is not null;
revoke all on dimension_private.snapshot_assets from public,anon,authenticated;

create function public.vortex_snapshot_uses(path text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from dimension_private.snapshot_assets where asset=path)
$$;
create policy vortex_keep_snapshot_media on storage.objects as restrictive for delete to authenticated
  using (bucket_id not in ('dimension-avatars','dimension-tracks','dimension-section-photos')
    or not public.vortex_snapshot_uses(name));

-- A skipped delete makes the existing media removal RPC return false.
create function dimension_private.protect_snapshot_media()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select from auth.users where id=old.member) and public.vortex_snapshot_uses(old.asset) then
    return null;
  end if;
  return old;
end;
$$;
revoke all on function dimension_private.protect_snapshot_media() from public,anon,authenticated;
create trigger protect_snapshot_media before delete on dimension_private.vortex_r2_media
for each row execute function dimension_private.protect_snapshot_media();

create function public.vortex_version_inventory()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare base jsonb:=public.vortex_storage_media_inventory();
begin
  return base || jsonb_build_object('snapshots',coalesce(
    (select jsonb_agg(asset) from dimension_private.snapshot_assets),'[]'::jsonb));
end;
$$;
revoke all on function public.vortex_snapshots(text,text,uuid,jsonb),public.vortex_snapshot_uses(text),
  public.vortex_version_inventory() from public,anon,authenticated;
grant execute on function public.vortex_snapshots(text,text,uuid,jsonb),public.vortex_snapshot_uses(text),
  public.vortex_version_inventory() to authenticated;
commit;

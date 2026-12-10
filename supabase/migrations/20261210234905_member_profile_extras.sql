begin;

create table dimension_private.profile_preview_links (
  owner_id uuid primary key references dimension_private.member_profiles(owner_id) on delete cascade,
  token_hash bytea not null unique,
  expires_at timestamptz not null
);

create table dimension_private.profile_daily_stats (
  owner_id uuid not null references dimension_private.member_profiles(owner_id) on delete cascade,
  event_day date not null,
  destination text not null,
  count bigint not null default 1,
  primary key (owner_id, event_day, destination)
);

alter table dimension_private.profile_preview_links enable row level security;
alter table dimension_private.profile_daily_stats enable row level security;
revoke all on dimension_private.profile_preview_links, dimension_private.profile_daily_stats from public, anon, authenticated;

create function dimension_private.clean_profile_extras(extras jsonb)
returns jsonb language plpgsql immutable set search_path = ''
as $$
declare
  featured jsonb := extras->'featured';
  showcase jsonb := extras->'badgeShowcase';
  visible_badges jsonb := '[]'::jsonb;
  badge jsonb;
  item text;
begin
  if jsonb_typeof(extras) is distinct from 'object'
    or extras->>'preset' is null or extras->>'preset' not in ('none','minimal','after-dark','sakura')
  then raise exception 'Choose a valid profile preset.' using errcode = '22023'; end if;
  foreach item in array array['showNowPlaying','privatePreview','stats'] loop
    if jsonb_typeof(extras->item) is distinct from 'boolean' then
      raise exception 'Choose valid profile extras.' using errcode = '22023';
    end if;
  end loop;
  if jsonb_typeof(featured) is distinct from 'object'
    or jsonb_typeof(featured->'enabled') is distinct from 'boolean'
    or jsonb_typeof(featured->'title') is distinct from 'string' or char_length(featured->>'title') > 64
    or jsonb_typeof(featured->'description') is distinct from 'string' or char_length(featured->>'description') > 160
    or jsonb_typeof(featured->'url') is distinct from 'string' or char_length(featured->>'url') > 350
    or jsonb_typeof(featured->'image') is distinct from 'string' or char_length(featured->>'image') > 350
    or (featured->>'url' <> '' and featured->>'url' !~* '^https://[a-z0-9][a-z0-9.-]*\.[a-z0-9-]+([:/?#][^[:space:]]*)?$')
    or (featured->>'image' <> '' and featured->>'image' !~* '^https://[a-z0-9][a-z0-9.-]*\.[a-z0-9-]+([:/?#][^[:space:]]*)?$')
    or ((featured->>'enabled')::boolean and (btrim(featured->>'title') = '' or featured->>'url' = ''))
  then raise exception 'Enter a title and valid HTTPS link for the featured card.' using errcode = '22023'; end if;

  if jsonb_typeof(showcase) is distinct from 'object'
    or jsonb_typeof(showcase->'enabled') is distinct from 'boolean'
    or jsonb_typeof(showcase->'order') is distinct from 'array'
  then raise exception 'Choose valid badge showcase settings.' using errcode = '22023'; end if;
  if jsonb_array_length(showcase->'order') > 11 then
    raise exception 'Choose up to eleven badges.' using errcode = '22023';
  end if;
  for badge in select value from jsonb_array_elements(showcase->'order') loop
    if jsonb_typeof(badge) is distinct from 'string'
      or badge #>> '{}' not in ('owner','staff','dev','trusted','friend','og-beta','creator','contributor','supporter','event-winner','age')
      or visible_badges @> jsonb_build_array(badge)
    then raise exception 'Choose valid badges without duplicates.' using errcode = '22023'; end if;
    visible_badges := visible_badges || jsonb_build_array(badge);
  end loop;
  return jsonb_build_object(
    'preset', extras->'preset', 'showNowPlaying', extras->'showNowPlaying', 'privatePreview', extras->'privatePreview',
    'stats', extras->'stats', 'badgeShowcase', jsonb_build_object('enabled', showcase->'enabled', 'order', visible_badges),
    'featured', jsonb_build_object('enabled', featured->'enabled','title', btrim(featured->>'title'),
      'description', btrim(featured->>'description'),'url', featured->'url','image', featured->'image')
  );
end;
$$;

create function public.dimension_create_profile_preview()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  member uuid := auth.uid();
  handle text;
  token text := gen_random_uuid()::text;
  expiry timestamptz := now() + interval '24 hours';
begin
  if member is null or not public.dimension_is_invited() then
    raise exception 'An active invitation is required.' using errcode = '42501';
  end if;
  select username into handle from dimension_private.member_profiles
    where owner_id = member and draft #> '{extras,privatePreview}' = 'true'::jsonb for update;
  if not found then raise exception 'Enable private preview links and save your draft first.' using errcode = '22023'; end if;
  insert into dimension_private.profile_preview_links(owner_id,token_hash,expires_at)
    values (member, sha256(convert_to(token,'UTF8')), expiry)
    on conflict (owner_id) do update set token_hash = excluded.token_hash, expires_at = excluded.expires_at;
  return jsonb_build_object('username',handle,'token',token,'expiresAt',expiry);
end;
$$;

create function public.dimension_revoke_profile_preview()
returns void language sql security definer set search_path = ''
as $$
  delete from dimension_private.profile_preview_links where owner_id = (select auth.uid());
$$;

create function public.dimension_read_profile_preview(profile_username text, preview_token text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select dimension_private.effective_cosmetics(profile.draft, dimension_private.locked_cosmetics(profile.owner_id))
    || dimension_private.profile_badges(profile.owner_id) || jsonb_build_object('username', profile.username, 'showComments', false,
      'connections', coalesce((select jsonb_object_agg(platform,profile_url)
        from dimension_private.social_connections where owner_id = profile.owner_id), '{}'::jsonb))
  from dimension_private.profile_preview_links link join dimension_private.member_profiles profile using(owner_id)
  where link.token_hash = sha256(convert_to(preview_token,'UTF8')) and link.expires_at > now()
    and profile.username = profile_username and profile.draft #> '{extras,privatePreview}' = 'true'::jsonb;
$$;

create function public.dimension_record_profile_event(profile_username text, link_url text default '')
returns void language plpgsql security definer set search_path = ''
as $$
declare
  target uuid;
begin
  if link_url is null or char_length(link_url) > 350 then return; end if;
  select owner_id into target from dimension_private.member_profiles as profile
    where username = profile_username and published #> '{extras,stats}' = 'true'::jsonb
      and (link_url = ''
        or (published #> '{extras,featured,enabled}' = 'true'::jsonb and published #>> '{extras,featured,url}' = link_url)
        or published->'customLinks' @> jsonb_build_array(jsonb_build_object('url',link_url))
        or exists(select 1 from jsonb_array_elements(coalesce(published->'sections','[]'::jsonb)) section
          where section->'links' @> jsonb_build_array(jsonb_build_object('url',link_url)))
        or exists(select 1 from dimension_private.social_connections where owner_id = profile.owner_id and platform <> 'youtube' and profile_url = link_url)
        or (published #> '{anilist,enabled}' = 'true'::jsonb
          and lower(link_url) = lower('https://anilist.co/user/' || (published #>> '{anilist,username}') || '/')));
  if target is null then return; end if;
  insert into dimension_private.profile_daily_stats as stats (owner_id,event_day,destination)
  values (target, (now() at time zone 'UTC')::date, link_url)
  on conflict (owner_id,event_day,destination) do update set count = stats.count + 1;
end;
$$;

create function public.dimension_my_profile_stats()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  member uuid := auth.uid();
  first_day date := (now() at time zone 'UTC')::date - 29;
begin
  if member is null or not public.dimension_is_invited() then
    raise exception 'An active invitation is required.' using errcode = '42501';
  end if;
  delete from dimension_private.profile_daily_stats where owner_id = member and event_day < first_day;
  return (select jsonb_build_object(
    'views', coalesce(sum(total) filter (where destination = ''),0),
    'links', coalesce(jsonb_agg(jsonb_build_object('url',destination,'clicks',total) order by total desc,destination)
      filter (where destination <> ''),'[]'::jsonb)
  ) from (select destination, sum(count) total from dimension_private.profile_daily_stats
    where owner_id = member and event_day >= first_day group by destination) counts);
end;
$$;

revoke all on function dimension_private.clean_profile_extras(jsonb), public.dimension_create_profile_preview(),
  public.dimension_revoke_profile_preview(), public.dimension_read_profile_preview(text,text),
  public.dimension_record_profile_event(text,text), public.dimension_my_profile_stats() from public, anon, authenticated;
grant execute on function public.dimension_create_profile_preview(), public.dimension_revoke_profile_preview(),
  public.dimension_my_profile_stats() to authenticated;
grant execute on function public.dimension_read_profile_preview(text,text) to service_role;
grant execute on function public.dimension_record_profile_event(text,text) to anon, authenticated;

create or replace function public.dimension_save_profile(profile_username text, details jsonb, action text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  member_id uuid := auth.uid();
  handle text := lower(btrim(profile_username));
  saved_handle text;
  name text := btrim(coalesce(details->>'name', ''));
  bio text := btrim(coalesce(details->>'bio', ''));
  avatar text := nullif(details->>'avatar','');
  track text := nullif(details->>'track','');
  public_track text;
  background_asset text := details->>'background';
  public_background text;
  links jsonb := coalesce(details->'links','[]'::jsonb);
  link jsonb;
  cleaned_links jsonb := '[]'::jsonb;
  cleaned_sections jsonb;
  cleaned_custom_links jsonb;
  cleaned jsonb;
  previous_draft jsonb;
  public_avatar text;
  visible boolean;
begin
  if member_id is null or not public.dimension_is_invited() then
    raise exception 'An active invitation is required.' using errcode = '42501';
  end if;
  if action is null or action not in ('draft','publish','unpublish') then
    raise exception 'Choose a valid save action.' using errcode = '22023';
  end if;
  if action = 'unpublish' then
    update dimension_private.member_profiles set published = null where owner_id = member_id;
    return public.dimension_my_profile();
  end if;
  if handle is null or handle !~ '^[a-z0-9][a-z0-9_-]{2,23}$' or handle = 'dimension' then
    raise exception 'Choose an available username with 3–24 letters, numbers, hyphens, or underscores.' using errcode = '22023';
  end if;
  if char_length(name) not between 1 and 64 or char_length(bio) > 1200 then
    raise exception 'Enter a display name and keep your bio under 1,201 characters.' using errcode = '22023';
  end if;
  if jsonb_typeof(links) <> 'array' or jsonb_array_length(links) > 3 then
    raise exception 'Add up to three social links.' using errcode = '22023';
  end if;
  for link in select value from jsonb_array_elements(links) loop
    if coalesce(char_length(btrim(link->>'label')),0) not between 1 and 24
      or coalesce(char_length(link->>'url'),0) not between 9 and 350
      or (link->>'url') !~ '^https://[^[:space:]/]+'
    then raise exception 'Use a label and an HTTPS URL for each social link.' using errcode = '22023'; end if;
    cleaned_links := cleaned_links || jsonb_build_array(jsonb_build_object(
      'label', btrim(link->>'label'), 'url', link->>'url'
    ));
  end loop;
  cleaned_sections := dimension_private.clean_profile_sections(details->'sections');
  cleaned_custom_links := dimension_private.clean_profile_links(details->'customLinks', 8);
  select draft into previous_draft from dimension_private.member_profiles
    where owner_id = member_id for update;
  if avatar is not null and avatar is distinct from previous_draft->>'avatar' and not exists (
    select 1 from storage.objects
    where bucket_id = 'dimension-avatars' and storage.objects.name = avatar
      and owner_id = member_id::text
  ) then
    raise exception 'Use a photo uploaded by this account.' using errcode = '22023';
  end if;
  if track is not null and track is distinct from previous_draft->>'track' and not exists (
    select 1 from storage.objects where bucket_id = 'dimension-tracks'
      and storage.objects.name = track and owner_id = member_id::text
  ) then
    raise exception 'Use an MP3 uploaded by this account.' using errcode = '22023';
  end if;
  if background_asset is not null and (
    jsonb_typeof(details->'background') <> 'string' or
    background_asset !~ ('^' || member_id::text || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.](png|gif|mp4)$')
  ) then
    raise exception 'Use a background uploaded by this account.' using errcode = '22023';
  end if;
  cleaned := jsonb_build_object('name',name,'bio',bio,'avatar',avatar,'links',cleaned_links,'track',track);
  if details ? 'background' then
    cleaned := cleaned || jsonb_build_object('background', background_asset);
  end if;
  if cleaned_sections is not null then
    cleaned := cleaned || jsonb_build_object('sections', cleaned_sections);
  end if;
  if cleaned_custom_links is not null then
    cleaned := cleaned || jsonb_build_object('customLinks', cleaned_custom_links);
  end if;
  if details ? 'musicAlbum' then
    cleaned := cleaned || jsonb_build_object('musicAlbum',
      dimension_private.clean_music_album(details->'musicAlbum', member_id, previous_draft->'musicAlbum'));
  end if;
  if details ? 'extras' then
    cleaned := cleaned || jsonb_build_object('extras', dimension_private.clean_profile_extras(details->'extras'));
  end if;
  perform dimension_private.check_cosmetic_access(details, member_id);
  cleaned := cleaned || dimension_private.clean_profile_controls(details);

  insert into dimension_private.member_profiles as current_profile (owner_id,username,draft,published)
  values (member_id, handle, cleaned, case when action = 'publish' then cleaned end)
  on conflict (owner_id) do update
  set (draft, published) = (
    select next_profile.draft,
      case when action = 'publish' then next_profile.draft else current_profile.published end
    from (
      select jsonb_strip_nulls(jsonb_build_object(
        'background', current_profile.draft->'background',
        'sections', current_profile.draft->'sections',
        'sectionOrder', current_profile.draft->'sectionOrder',
        'showComments', current_profile.draft->'showComments',
        'musicAlbum', current_profile.draft->'musicAlbum',
        'extras', current_profile.draft->'extras',
        'commentAppearance', current_profile.draft->'commentAppearance',
        'entryBackground', current_profile.draft->'entryBackground',
        'openingAnimation', current_profile.draft->'openingAnimation',
        'nameParticles', current_profile.draft->'nameParticles',
        'nameParticleColors', current_profile.draft->'nameParticleColors',
        'anilist', current_profile.draft->'anilist',
        'anilistNote', current_profile.draft->'anilistNote',
        'anilistStatus', current_profile.draft->'anilistStatus',
        'anilistCustomList', current_profile.draft->'anilistCustomList',
        'anilistTitleColors', current_profile.draft->'anilistTitleColors',
        'anilistAppearance', current_profile.draft->'anilistAppearance',
        'emberColor', current_profile.draft->'emberColor',
        'backgroundEffect', current_profile.draft->'backgroundEffect',
        'nameGlow', current_profile.draft->'nameGlow',
        'typingSpeed', current_profile.draft->'typingSpeed',
        'cursorSettings', current_profile.draft->'cursorSettings',
        'profileLayout', current_profile.draft->'profileLayout',
        'navigationColor', current_profile.draft->'navigationColor',
        'navigationTextColor', current_profile.draft->'navigationTextColor',
        'audioButtonColor', current_profile.draft->'audioButtonColor',
        'audioButtonTextColor', current_profile.draft->'audioButtonTextColor',
        'profileBorder', current_profile.draft->'profileBorder',
        'glows', current_profile.draft->'glows',
        'nameEffect', current_profile.draft->'nameEffect',
        'visualizerColor', current_profile.draft->'visualizerColor',
        'visualizerStyle', current_profile.draft->'visualizerStyle',
        'visualizerSensitivity', current_profile.draft->'visualizerSensitivity',
        'audioVisualizer', current_profile.draft->'audioVisualizer',
        'sectionIconColor', current_profile.draft->'sectionIconColor',
        'customLinks', current_profile.draft->'customLinks'
      )) || excluded.draft as draft
    ) next_profile
  )
  where current_profile.username = excluded.username
  returning username, draft, published is not null, published->>'avatar', published->>'track', published->>'background'
  into saved_handle, cleaned, visible, public_avatar, public_track, public_background;
  if saved_handle is null then
    raise exception 'Your profile username is fixed after the first save.' using errcode = '22023';
  end if;
  if cleaned #> '{extras,privatePreview}' is distinct from 'true'::jsonb then
    delete from dimension_private.profile_preview_links where owner_id = member_id;
  end if;
  return jsonb_build_object('username',saved_handle,'draft',cleaned,'published',visible,'publicAvatar',public_avatar,'publicTrack',public_track,'publicBackground',public_background);
end;
$$;

create or replace function public.dimension_public_profile(profile_username text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select dimension_private.effective_cosmetics((((case when profile.published->'anilist'->'enabled' = 'true'::jsonb
    then profile.published else profile.published - 'anilist' - 'anilistNote' - 'anilistCustomList' end) - 'links') #- '{extras,privatePreview}')
    - case when profile.published #> '{musicAlbum,enabled}' = 'true'::jsonb then '{}'::text[] else array['musicAlbum'] end,
    dimension_private.locked_cosmetics(profile.owner_id)) || jsonb_build_object(
    'username', profile.username,
    'connections', coalesce((
      select jsonb_object_agg(platform, profile_url)
      from dimension_private.social_connections where owner_id = profile.owner_id
    ), '{}'::jsonb)
  ) || dimension_private.profile_badges(profile.owner_id)
  from dimension_private.member_profiles profile
  where profile.username = profile_username and profile.published is not null;
$$;

commit;

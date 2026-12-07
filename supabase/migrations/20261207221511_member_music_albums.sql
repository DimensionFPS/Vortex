begin;

create function dimension_private.clean_music_album(album jsonb, member_id uuid, previous_album jsonb)
returns jsonb language plpgsql stable set search_path = ''
as $$
declare
  song jsonb;
  title text;
  track_path text;
  cover_path text;
  cleaned jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(album) is distinct from 'object'
    or jsonb_typeof(album->'enabled') is distinct from 'boolean'
    or jsonb_typeof(album->'tracks') is distinct from 'array'
  then
    raise exception 'Choose valid music album settings.' using errcode = '22023';
  end if;
  if jsonb_array_length(album->'tracks') > 5 then
    raise exception 'Add up to five album songs.' using errcode = '22023';
  end if;

  for song in select value from jsonb_array_elements(album->'tracks') loop
    title := btrim(song->>'title', E' \n\r\t');
    track_path := song->>'track';
    cover_path := song->>'cover';
    if jsonb_typeof(song) is distinct from 'object'
      or jsonb_typeof(song->'title') is distinct from 'string'
      or char_length(title) not between 1 and 80
      or jsonb_typeof(song->'track') is distinct from 'string'
      or track_path !~ '^[0-9a-f-]{36}[.]mp3$'
    then
      raise exception 'Give each album song a title and an MP3.' using errcode = '22023';
    end if;
    if not coalesce(previous_album->'tracks' @> jsonb_build_array(jsonb_build_object('track', track_path)), false)
      and not exists (select 1 from storage.objects
        where bucket_id = 'dimension-tracks' and name = track_path and owner_id = member_id::text)
    then
      raise exception 'Use album music uploaded by this account.' using errcode = '22023';
    end if;
    if cover_path is not null and (
      jsonb_typeof(song->'cover') is distinct from 'string' or cover_path !~ '^[0-9a-f-]{36}[.]webp$'
      or (not coalesce(previous_album->'tracks' @> jsonb_build_array(jsonb_build_object('cover', cover_path)), false)
        and not exists (select 1 from storage.objects
          where bucket_id = 'dimension-avatars' and name = cover_path and owner_id = member_id::text))
    ) then
      raise exception 'Use album artwork uploaded by this account.' using errcode = '22023';
    end if;
    cleaned := cleaned || jsonb_build_array(jsonb_build_object('title', title, 'track', track_path, 'cover', cover_path));
  end loop;
  return jsonb_build_object('enabled', album->'enabled', 'tracks', cleaned);
end;
$$;

revoke all on function dimension_private.clean_music_album(jsonb, uuid, jsonb) from public, anon, authenticated;

create index member_profiles_published_music_album on dimension_private.member_profiles
  using gin ((published->'musicAlbum') jsonb_path_ops);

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
  return jsonb_build_object('username',saved_handle,'draft',cleaned,'published',visible,'publicAvatar',public_avatar,'publicTrack',public_track,'publicBackground',public_background);
end;
$$;

create or replace function public.dimension_public_profile(profile_username text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select dimension_private.effective_cosmetics((case when profile.published->'anilist'->'enabled' = 'true'::jsonb
    then profile.published else profile.published - 'anilist' - 'anilistNote' - 'anilistCustomList' end) - 'links'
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

create or replace function public.dimension_track_is_published(object_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from dimension_private.member_profiles where published->>'track' = object_path)
    or exists (
      select 1 from dimension_private.member_profiles
      where published->'musicAlbum' @> jsonb_build_object('enabled', true, 'tracks',
        jsonb_build_array(jsonb_build_object('track', object_path)))
    );
$$;

create or replace function public.dimension_track_in_use(object_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from dimension_private.member_profiles
    where (owner_id = (select auth.uid()) or (select public.dimension_is_owner()))
      and (published->>'track' = object_path or draft->>'track' = object_path
        or draft #> '{musicAlbum,tracks}' @> jsonb_build_array(jsonb_build_object('track', object_path))
        or published->'musicAlbum' @> jsonb_build_object('enabled', true, 'tracks',
          jsonb_build_array(jsonb_build_object('track', object_path))))
  );
$$;

create or replace function public.dimension_avatar_is_published(object_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from dimension_private.member_profiles where published->>'avatar' = object_path)
    or exists (
      select 1 from dimension_private.member_profiles
      where published->'musicAlbum' @> jsonb_build_object('enabled', true, 'tracks',
        jsonb_build_array(jsonb_build_object('cover', object_path)))
    );
$$;

create or replace function public.dimension_avatar_in_use(object_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from dimension_private.member_profiles
    where (owner_id = (select auth.uid()) or (select public.dimension_is_owner()))
      and (published->>'avatar' = object_path or draft->>'avatar' = object_path
        or draft #> '{musicAlbum,tracks}' @> jsonb_build_array(jsonb_build_object('cover', object_path))
        or published->'musicAlbum' @> jsonb_build_object('enabled', true, 'tracks',
          jsonb_build_array(jsonb_build_object('cover', object_path))))
  );
$$;

commit;

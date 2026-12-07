begin;

create function dimension_private.cosmetic_catalog()
returns table(cosmetic_id text, option_path text[], option_value text, fallback text)
language sql immutable set search_path = ''
as $$
  select kind || ':' || option_id, string_to_array(kind, '.'), option_id, default_option
  from (values
    ('openingAnimation', 'fade', array['zoom','slide','slide-down','slide-left','curtain','iris','kon']),
    ('backgroundEffect', 'none', array['rain','snow','storm','fog','fireflies','stars']),
    ('nameEffect', 'none', array['rainbow','typing']),
    ('nameParticles', 'none', array['sparkles','embers','dots','hearts']),
    ('cursorSettings.trail', 'none', array['comet','sparkles','dots']),
    ('profileBorder.style', 'none', array['solid','dashed','dotted']),
    ('visualizerStyle', 'bars', array['dots','waveform','pulse'])
  ) as groups(kind, default_option, options)
  cross join lateral unnest(options) as option_id;
$$;

create table dimension_private.cosmetic_rules (
  cosmetic_id text primary key,
  exclusive boolean not null default false
);
create table dimension_private.cosmetic_grants (
  cosmetic_id text not null references dimension_private.cosmetic_rules(cosmetic_id) on delete cascade,
  member_id uuid not null references dimension_private.member_profiles(owner_id) on delete cascade,
  primary key (cosmetic_id, member_id)
);
create index cosmetic_grants_member on dimension_private.cosmetic_grants(member_id);
alter table dimension_private.cosmetic_rules enable row level security;
alter table dimension_private.cosmetic_grants enable row level security;
revoke all on dimension_private.cosmetic_rules, dimension_private.cosmetic_grants from public, anon, authenticated;

create function dimension_private.locked_cosmetics(member uuid)
returns text[] language sql stable set search_path = ''
as $$
  select coalesce(array_agg(rule.cosmetic_id order by rule.cosmetic_id), '{}'::text[])
  from dimension_private.cosmetic_rules rule
  where rule.exclusive and not exists (
    select 1 from dimension_private.cosmetic_grants grant_row
    where grant_row.cosmetic_id = rule.cosmetic_id and grant_row.member_id = member
  );
$$;

create function dimension_private.effective_cosmetics(settings jsonb, locked text[])
returns jsonb language plpgsql immutable strict set search_path = ''
as $$
declare
  cosmetic record;
begin
  if cardinality(locked) = 0 then return settings; end if;
  for cosmetic in select * from dimension_private.cosmetic_catalog() where cosmetic_id = any(locked) loop
    if settings #>> cosmetic.option_path = cosmetic.option_value then
      settings := jsonb_set(settings, cosmetic.option_path, to_jsonb(cosmetic.fallback), false);
    elsif cosmetic.cosmetic_id = 'nameParticles:dots'
      and settings->>'nameParticles' is null and settings->>'nameEffect' = 'particles' then
      settings := jsonb_set(settings, '{nameParticles}', '"none"'::jsonb);
    end if;
  end loop;
  return settings;
end;
$$;

create function dimension_private.check_cosmetic_access(details jsonb, member uuid)
returns void language plpgsql stable set search_path = ''
as $$
begin
  if dimension_private.effective_cosmetics(details, dimension_private.locked_cosmetics(member)) is distinct from details then
    raise exception 'A selected cosmetic is exclusive. Reopen the editor to refresh your access.' using errcode = '22023';
  end if;
end;
$$;

revoke all on function dimension_private.cosmetic_catalog(), dimension_private.locked_cosmetics(uuid),
  dimension_private.effective_cosmetics(jsonb,text[]), dimension_private.check_cosmetic_access(jsonb,uuid)
  from public, anon, authenticated;

create function public.dimension_my_locked_cosmetics()
returns text[] language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.dimension_is_invited() then
    raise exception 'An active membership is required.' using errcode = '42501';
  end if;
  return dimension_private.locked_cosmetics((select auth.uid()));
end;
$$;

create function public.dimension_owner_cosmetic_access(cosmetic text, after_username text default '')
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform dimension_private.require_member_owner();
  if not exists (select 1 from dimension_private.cosmetic_catalog() where cosmetic_id = cosmetic) then
    raise exception 'Choose a valid cosmetic.' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'exclusive', coalesce((select rule.exclusive from dimension_private.cosmetic_rules rule where rule.cosmetic_id = cosmetic), false),
    'members', (
      select coalesce(jsonb_agg(username order by username), '[]'::jsonb)
      from (
        select profile.username
        from dimension_private.cosmetic_grants grant_row
        join dimension_private.member_profiles profile on profile.owner_id = grant_row.member_id
        where grant_row.cosmetic_id = cosmetic and profile.username > coalesce(after_username, '')
        order by profile.username
        limit 26
      ) members
    )
  );
end;
$$;

create function public.dimension_owner_set_cosmetic_rule(cosmetic text, is_exclusive boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform dimension_private.require_member_owner();
  if is_exclusive is null or not exists (select 1 from dimension_private.cosmetic_catalog() where cosmetic_id = cosmetic) then
    raise exception 'Choose a valid cosmetic and access setting.' using errcode = '22023';
  end if;
  insert into dimension_private.cosmetic_rules(cosmetic_id, exclusive) values (cosmetic, is_exclusive)
  on conflict (cosmetic_id) do update set exclusive = excluded.exclusive;
end;
$$;

create function public.dimension_owner_set_cosmetic_grant(cosmetic text, profile_username text, allowed boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  member uuid;
begin
  perform dimension_private.require_member_owner();
  if allowed is null or not exists (select 1 from dimension_private.cosmetic_catalog() where cosmetic_id = cosmetic) then
    raise exception 'Choose a valid cosmetic and access setting.' using errcode = '22023';
  end if;
  select owner_id into member from dimension_private.member_profiles
  where username = lower(btrim(profile_username));
  if member is null then
    raise exception 'No profile matches that username.' using errcode = '22023';
  end if;
  if allowed then
    insert into dimension_private.cosmetic_rules(cosmetic_id) values (cosmetic) on conflict do nothing;
    insert into dimension_private.cosmetic_grants(cosmetic_id, member_id) values (cosmetic, member) on conflict do nothing;
  else
    delete from dimension_private.cosmetic_grants where cosmetic_id = cosmetic and member_id = member;
  end if;
end;
$$;

revoke all on function public.dimension_my_locked_cosmetics(), public.dimension_owner_cosmetic_access(text,text),
  public.dimension_owner_set_cosmetic_rule(text,boolean), public.dimension_owner_set_cosmetic_grant(text,text,boolean)
  from public, anon, authenticated;
grant execute on function public.dimension_my_locked_cosmetics(), public.dimension_owner_cosmetic_access(text,text),
  public.dimension_owner_set_cosmetic_rule(text,boolean), public.dimension_owner_set_cosmetic_grant(text,text,boolean)
  to authenticated;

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
        'commentAppearance', current_profile.draft->'commentAppearance',
        'entryBackground', current_profile.draft->'entryBackground',
        'openingAnimation', current_profile.draft->'openingAnimation',
        'nameParticles', current_profile.draft->'nameParticles',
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

create or replace function public.dimension_my_profile()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'username', username, 'draft', dimension_private.effective_cosmetics(draft, dimension_private.locked_cosmetics(owner_id)), 'published', published is not null,
    'publicAvatar', published->>'avatar', 'publicTrack', published->>'track', 'publicBackground', published->>'background'
  ) || dimension_private.profile_badges(owner_id)
  from dimension_private.member_profiles
  where owner_id = (select auth.uid()) and (select public.dimension_is_invited());
$$;

create or replace function public.dimension_public_profile(profile_username text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select dimension_private.effective_cosmetics((case when profile.published->'anilist'->'enabled' = 'true'::jsonb
    then profile.published else profile.published - 'anilist' - 'anilistNote' - 'anilistCustomList' end) - 'links', dimension_private.locked_cosmetics(profile.owner_id)) || jsonb_build_object(
    'username', profile.username,
    'connections', coalesce((
      select jsonb_object_agg(platform, profile_url)
      from dimension_private.social_connections where owner_id = profile.owner_id
    ), '{}'::jsonb)
  ) || dimension_private.profile_badges(profile.owner_id)
  from dimension_private.member_profiles profile
  where profile.username = profile_username and profile.published is not null;
$$;

create or replace function public.dimension_owner_profile(profile_username text, published_copy boolean)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  profile dimension_private.member_profiles%rowtype;
  source jsonb;
  locked text[];
begin
  perform dimension_private.require_member_owner();
  select * into profile from dimension_private.member_profiles where username = profile_username;
  source := case when published_copy then profile.published else profile.draft end;
  if source is null then
    return null;
  end if;
  locked := dimension_private.locked_cosmetics(profile.owner_id);
  return dimension_private.effective_cosmetics(source, locked) || dimension_private.profile_badges(profile.owner_id) || jsonb_build_object(
    'memberId', profile.owner_id,
    'lockedCosmetics', locked,
    'connections', coalesce((
      select jsonb_object_agg(platform, profile_url)
        from dimension_private.social_connections where owner_id = profile.owner_id
    ), '{}'::jsonb),
    'draftBackground', profile.draft->>'background',
    'publicBackground', profile.published->>'background',
    'version', md5(source::text)
  );
end;
$$;

create or replace function public.dimension_owner_save_profile(
  profile_username text, published_copy boolean, expected_version text, details jsonb
)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  target_id uuid;
  asset_kind text;
  asset_path text;
  current_copy jsonb;
  next_copy jsonb;
  display_name text := btrim(details->>'name');
  profile_bio text := btrim(coalesce(details->>'bio', ''));
begin
  perform dimension_private.require_member_owner();
  if jsonb_typeof(details->'name') is distinct from 'string'
    or char_length(display_name) not between 1 and 64 or char_length(profile_bio) > 1200
    or (details ? 'bio' and jsonb_typeof(details->'bio') is distinct from 'string')
    or (details ? 'sections' and jsonb_typeof(details->'sections') is distinct from 'array')
    or (details ? 'customLinks' and jsonb_typeof(details->'customLinks') is distinct from 'array')
    or published_copy is null then
    raise exception 'Check the display name, bio, sections, and links.' using errcode = '22023';
  end if;

  select owner_id, case when published_copy then published else draft end into target_id, current_copy
    from dimension_private.member_profiles where username = profile_username for update;
  if current_copy is null or expected_version is distinct from md5(current_copy::text) then
    raise exception 'This profile changed. Reopen it to load the latest version.' using errcode = '40001';
  end if;

  perform dimension_private.check_cosmetic_access(details, target_id);
  next_copy := current_copy || jsonb_build_object('name', display_name)
    || dimension_private.clean_profile_controls(details);
  if details ? 'bio' then
    next_copy := next_copy || jsonb_build_object('bio', profile_bio);
  end if;

  foreach asset_kind in array array['avatar', 'track', 'background'] loop
    if not (details ? asset_kind) then continue; end if;
    asset_path := details->>asset_kind;
    if asset_path is not null then
      if jsonb_typeof(details->asset_kind) is distinct from 'string' then
        raise exception 'Choose a valid media file.' using errcode = '22023';
      end if;
      if asset_kind = 'background' then
        if asset_path !~ ('^' || target_id::text || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.](png|gif|mp4)$') then
          raise exception 'Upload the background for this member first.' using errcode = '22023';
        end if;
      elsif asset_path is distinct from current_copy->>asset_kind and not exists (
        select 1 from storage.objects
          where bucket_id = case asset_kind when 'avatar' then 'dimension-avatars' else 'dimension-tracks' end
            and name = asset_path and owner_id = (select auth.uid())::text
      ) then
        raise exception 'Upload the media file before saving.' using errcode = '22023';
      end if;
    end if;
    next_copy := next_copy || jsonb_build_object(asset_kind, asset_path);
  end loop;
  if details ? 'sections' then
    next_copy := next_copy || jsonb_build_object('sections', dimension_private.clean_profile_sections(details->'sections'));
  end if;
  if details ? 'customLinks' then
    next_copy := next_copy || jsonb_build_object('customLinks', dimension_private.clean_profile_links(details->'customLinks', 8));
  end if;

  if published_copy then
    update dimension_private.member_profiles set published = next_copy where username = profile_username;
  else
    update dimension_private.member_profiles set draft = next_copy where username = profile_username;
  end if;
  return md5(next_copy::text);
end;
$$;

commit;

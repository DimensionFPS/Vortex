begin;

create or replace function dimension_private.clean_music_album(album jsonb, member_id uuid, previous_album jsonb)
returns jsonb language plpgsql stable set search_path = ''
as $$
declare
  song jsonb;
  title text;
  track_path text;
  cover_path text;
  cleaned jsonb := '[]'::jsonb;
  album_style jsonb := album->'appearance';
  panel_opacity numeric;
  background_blur numeric;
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
  if album ? 'appearance' then
    if jsonb_typeof(album_style) is distinct from 'object'
      or jsonb_typeof(album_style->'color') is distinct from 'string'
      or album_style->>'color' !~ '^#[0-9A-Fa-f]{6}$'
      or jsonb_typeof(album_style->'opacity') is distinct from 'number'
      or jsonb_typeof(album_style->'blur') is distinct from 'number'
    then
      raise exception 'Choose valid album appearance settings.' using errcode = '22023';
    end if;
    panel_opacity := (album_style->>'opacity')::numeric;
    background_blur := (album_style->>'blur')::numeric;
    if panel_opacity <> trunc(panel_opacity) or panel_opacity not between 0 and 100
      or background_blur <> trunc(background_blur) or background_blur not between 0 and 24
    then
      raise exception 'Choose a valid album opacity and blur.' using errcode = '22023';
    end if;
    album_style := jsonb_build_object('color', lower(album_style->>'color'), 'opacity', panel_opacity, 'blur', background_blur);
  else
    album_style := previous_album->'appearance';
  end if;
  return jsonb_build_object('enabled', album->'enabled', 'tracks', cleaned)
    || case when album_style is null then '{}'::jsonb else jsonb_build_object('appearance', album_style) end;
end;
$$;

commit;

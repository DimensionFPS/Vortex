begin;

create or replace function dimension_private.clean_profile_controls(details jsonb)
returns jsonb language plpgsql immutable set search_path = ''
as $$
declare
  control_color text;
  comment_style jsonb := details->'commentAppearance';
  comment_opacity numeric;
  comment_blur numeric;
  particle_key text;
  particle_color jsonb;
  particle_colors jsonb := '{}'::jsonb;
  section_order_key jsonb;
  seen_built_ins text[] := '{}';
  anilist jsonb := details->'anilist';
  anilist_username text;
  anilist_note text := btrim(details->>'anilistNote', E' \n\r\t');
  anilist_appearance jsonb := details->'anilistAppearance';
  anilist_custom_list text := btrim(details->>'anilistCustomList', E' \n\r\t');
  anilist_title_colors jsonb := details->'anilistTitleColors';
  anilist_opacity numeric;
  anilist_blur numeric;
  entry_background text := details->>'entryBackground';
  opening_animation text := details->>'openingAnimation';
  section_icon_color text := details->>'sectionIconColor';
  cleaned jsonb;
  glow_part text;
  glow_setting jsonb;
  glow_intensity numeric;
  clean_glows jsonb := '{}'::jsonb;
  typing_speed numeric;
  cursor_config jsonb := details->'cursorSettings';
  profile_layout jsonb := details->'profileLayout';
  profile_border jsonb := details->'profileBorder';
  border_width numeric;
  layout_button text;
  layout_position jsonb;
  layout_axis text;
  layout_coordinate numeric;
  clean_layout jsonb;
begin
  cleaned := '{}'::jsonb;
  if details ? 'showComments' then
    if jsonb_typeof(details->'showComments') is distinct from 'boolean' then
      raise exception 'Choose whether to show the comments section.' using errcode = '22023';
    end if;
    cleaned := cleaned || jsonb_build_object('showComments', details->'showComments');
  end if;
  if details ? 'commentAppearance' then
    if jsonb_typeof(comment_style) is distinct from 'object'
      or jsonb_typeof(comment_style->'opacity') is distinct from 'number'
    then
      raise exception 'Choose valid comment appearance settings.' using errcode = '22023';
    end if;
    foreach control_color in array array['panel', 'card', 'text', 'accent'] loop
      if jsonb_typeof(comment_style->control_color) is distinct from 'string'
        or comment_style->>control_color !~ '^#[0-9A-Fa-f]{6}$'
      then
        raise exception 'Choose valid comment colors.' using errcode = '22023';
      end if;
    end loop;
    comment_opacity := (comment_style->>'opacity')::numeric;
    if comment_opacity <> trunc(comment_opacity) or comment_opacity not between 0 and 100 then
      raise exception 'Choose a valid comments panel opacity.' using errcode = '22023';
    end if;
    cleaned := cleaned || jsonb_build_object('commentAppearance', jsonb_build_object(
      'panel', lower(comment_style->>'panel'), 'card', lower(comment_style->>'card'),
      'text', lower(comment_style->>'text'), 'accent', lower(comment_style->>'accent'), 'opacity', comment_opacity
    ));
    if comment_style ? 'blur' then
      if jsonb_typeof(comment_style->'blur') is distinct from 'number' then
        raise exception 'Choose a valid comments panel blur.' using errcode = '22023';
      end if;
      comment_blur := (comment_style->>'blur')::numeric;
      if comment_blur <> trunc(comment_blur) or comment_blur not between 0 and 24 then
        raise exception 'Choose a valid comments panel blur.' using errcode = '22023';
      end if;
      cleaned := jsonb_set(cleaned, '{commentAppearance,blur}', to_jsonb(comment_blur));
    end if;
    if comment_style ? 'border' then
      if jsonb_typeof(comment_style->'border') is distinct from 'string'
        or comment_style->>'border' !~ '^#[0-9A-Fa-f]{6}$'
      then
        raise exception 'Choose a valid comment box border color.' using errcode = '22023';
      end if;
      cleaned := jsonb_set(cleaned, '{commentAppearance,border}', to_jsonb(lower(comment_style->>'border')));
    end if;
  end if;
  if details ? 'sectionOrder' then
    if jsonb_typeof(details->'sectionOrder') is distinct from 'array' then
      raise exception 'Choose a valid section order.' using errcode = '22023';
    end if;
    if jsonb_array_length(details->'sectionOrder') > 11 then
      raise exception 'Choose a valid section order.' using errcode = '22023';
    end if;
    for section_order_key in select value from jsonb_array_elements(details->'sectionOrder') loop
      if jsonb_typeof(section_order_key) is distinct from 'string'
        or section_order_key #>> '{}' not in ('section', 'anilist', 'comments')
      then
        raise exception 'Choose a valid section order.' using errcode = '22023';
      end if;
      if section_order_key <> '"section"'::jsonb then
        control_color := section_order_key #>> '{}';
        if control_color = any(seen_built_ins) then
          raise exception 'Include AniList and Comments only once in the section order.' using errcode = '22023';
        end if;
        seen_built_ins := array_append(seen_built_ins, control_color);
      end if;
    end loop;
    cleaned := cleaned || jsonb_build_object('sectionOrder', details->'sectionOrder');
  end if;
  if details ? 'entryBackground' and (
    jsonb_typeof(details->'entryBackground') is distinct from 'string'
    or entry_background !~ '^#[0-9A-Fa-f]{6}$'
  ) then
    raise exception 'Choose a valid entry screen color.' using errcode = '22023';
  end if;
  if details ? 'anilist' then
    anilist_username := btrim(anilist->>'username');
    if jsonb_typeof(anilist) is distinct from 'object'
      or jsonb_typeof(anilist->'enabled') is distinct from 'boolean'
      or jsonb_typeof(anilist->'username') is distinct from 'string'
      or (anilist_username = '' and anilist->'enabled' = 'true'::jsonb)
      or (anilist_username <> '' and anilist_username !~ '^[0-9A-Za-z_-]{2,40}$')
    then
      raise exception 'Enter a valid AniList username.' using errcode = '22023';
    end if;
    cleaned := cleaned || jsonb_build_object('anilist', jsonb_build_object(
      'enabled', anilist->'enabled', 'username', anilist_username
    ));
  end if;
  if details ? 'anilistNote' then
    if jsonb_typeof(details->'anilistNote') is distinct from 'string'
      or char_length(anilist_note) > 500
    then
      raise exception 'Keep the AniList note to 500 characters or fewer.' using errcode = '22023';
    end if;
    cleaned := cleaned || jsonb_build_object('anilistNote', anilist_note);
  end if;
  if details ? 'anilistStatus' then
    if jsonb_typeof(details->'anilistStatus') is distinct from 'string'
      or details->>'anilistStatus' not in ('ALL', 'CURRENT', 'COMPLETED', 'PLANNING', 'PAUSED', 'DROPPED', 'CUSTOM')
    then
      raise exception 'Choose a valid AniList status.' using errcode = '22023';
    end if;
    cleaned := cleaned || jsonb_build_object('anilistStatus', details->'anilistStatus');
  end if;
  if details ? 'anilistCustomList' then
    if jsonb_typeof(details->'anilistCustomList') is distinct from 'string'
      or char_length(anilist_custom_list) > 100 or anilist_custom_list ~ '[[:cntrl:]]'
    then
      raise exception 'Enter a valid AniList custom list name.' using errcode = '22023';
    end if;
    cleaned := cleaned || jsonb_build_object('anilistCustomList', anilist_custom_list);
  end if;
  if details->>'anilistStatus' = 'CUSTOM' and coalesce(anilist_custom_list, '') = '' then
    raise exception 'Enter the name of an AniList custom list.' using errcode = '22023';
  end if;
  if details ? 'anilistTitleColors' then
    if jsonb_typeof(anilist_title_colors) is distinct from 'object'
      or jsonb_typeof(anilist_title_colors->'background') is distinct from 'string'
      or jsonb_typeof(anilist_title_colors->'text') is distinct from 'string'
      or anilist_title_colors->>'background' !~ '^#[0-9A-Fa-f]{6}$'
      or anilist_title_colors->>'text' !~ '^#[0-9A-Fa-f]{6}$'
    then
      raise exception 'Choose valid AniList card colors.' using errcode = '22023';
    end if;
    cleaned := cleaned || jsonb_build_object('anilistTitleColors', jsonb_build_object(
      'background', lower(anilist_title_colors->>'background'), 'text', lower(anilist_title_colors->>'text')
    ));
  end if;
  if details ? 'anilistAppearance' then
    if jsonb_typeof(anilist_appearance) is distinct from 'object'
      or jsonb_typeof(anilist_appearance->'color') is distinct from 'string'
      or anilist_appearance->>'color' !~ '^#[0-9A-Fa-f]{6}$'
      or jsonb_typeof(anilist_appearance->'opacity') is distinct from 'number'
      or jsonb_typeof(anilist_appearance->'blur') is distinct from 'number'
    then
      raise exception 'Choose valid AniList panel settings.' using errcode = '22023';
    end if;
    anilist_opacity := (anilist_appearance->>'opacity')::numeric;
    anilist_blur := (anilist_appearance->>'blur')::numeric;
    if anilist_opacity <> trunc(anilist_opacity) or anilist_opacity not between 0 and 100
      or anilist_blur <> trunc(anilist_blur) or anilist_blur not between 0 and 24
    then
      raise exception 'Choose valid AniList panel opacity and blur.' using errcode = '22023';
    end if;
    cleaned := cleaned || jsonb_build_object('anilistAppearance', jsonb_build_object(
      'color', lower(anilist_appearance->>'color'), 'opacity', anilist_opacity, 'blur', anilist_blur
    ));
  end if;
  if details ? 'emberColor' and (
    jsonb_typeof(details->'emberColor') is distinct from 'string'
    or details->>'emberColor' !~ '^#[0-9A-Fa-f]{6}$'
  ) then
    raise exception 'Choose a valid ember color.' using errcode = '22023';
  end if;
  if details ? 'backgroundEffect' and (
    jsonb_typeof(details->'backgroundEffect') is distinct from 'string'
    or details->>'backgroundEffect' not in ('none', 'rain', 'snow', 'storm', 'fog', 'fireflies', 'stars')
  ) then
    raise exception 'Choose a valid background effect.' using errcode = '22023';
  end if;
  if details ? 'nameParticles' and (jsonb_typeof(details->'nameParticles') <> 'string'
    or details->>'nameParticles' not in ('none', 'sparkles', 'dots', 'hearts', 'embers', 'snowflakes', 'petals', 'bubbles', 'fireflies', 'comets')) then
    raise exception 'Choose a valid particle style.' using errcode = '22023';
  end if;
  if details ? 'profileBorder' then
    if jsonb_typeof(profile_border) is distinct from 'object'
      or jsonb_typeof(profile_border->'style') is distinct from 'string'
      or profile_border->>'style' not in ('none', 'solid', 'dashed', 'dotted')
      or jsonb_typeof(profile_border->'color') is distinct from 'string'
      or profile_border->>'color' !~ '^#[0-9A-Fa-f]{6}$'
      or jsonb_typeof(profile_border->'width') is distinct from 'number'
    then
      raise exception 'Choose a valid profile border style, color, and thickness.' using errcode = '22023';
    end if;
    border_width := (profile_border->>'width')::numeric;
    if border_width <> trunc(border_width) or border_width not between 1 and 8 then
      raise exception 'Choose a profile border thickness between 1 and 8 pixels.' using errcode = '22023';
    end if;
  end if;
  if details ? 'profileLayout' then
    if jsonb_typeof(profile_layout) is distinct from 'object'
      or jsonb_typeof(profile_layout->'badges') is distinct from 'string'
      or profile_layout->>'badges' not in ('above', 'below')
      or jsonb_typeof(profile_layout->'showInvite') is distinct from 'boolean'
      or (profile_layout ? 'showSections' and jsonb_typeof(profile_layout->'showSections') is distinct from 'boolean')
    then
      raise exception 'Choose valid profile layout settings.' using errcode = '22023';
    end if;
    clean_layout := jsonb_build_object('badges', profile_layout->'badges', 'showInvite', profile_layout->'showInvite',
      'showSections', coalesce(profile_layout->'showSections', 'true'::jsonb));
    foreach layout_button in array array['volume', 'invite', 'sections'] loop
      layout_position := nullif(profile_layout->layout_button, 'null'::jsonb);
      if layout_position is null then
        clean_layout := clean_layout || jsonb_build_object(layout_button, null);
        continue;
      end if;
      foreach layout_axis in array array['x', 'y'] loop
        if jsonb_typeof(layout_position->layout_axis) is distinct from 'number' then
          raise exception 'Choose a valid button position.' using errcode = '22023';
        end if;
        layout_coordinate := (layout_position->>layout_axis)::numeric;
        if layout_coordinate <> trunc(layout_coordinate) or layout_coordinate not between 0 and 100 then
          raise exception 'Choose a valid button position.' using errcode = '22023';
        end if;
      end loop;
      clean_layout := clean_layout || jsonb_build_object(layout_button,
        jsonb_build_object('x', layout_position->'x', 'y', layout_position->'y'));
    end loop;
  end if;
  if details ? 'cursorSettings' and (
    jsonb_typeof(cursor_config) is distinct from 'object'
    or jsonb_typeof(cursor_config->'trail') is distinct from 'string'
    or cursor_config->>'trail' not in ('none', 'comet', 'sparkles', 'dots', 'sakura', 'kanji')
    or jsonb_typeof(cursor_config->'color') is distinct from 'string'
    or cursor_config->>'color' !~ '^#[0-9A-Fa-f]{6}$'
    or jsonb_typeof(cursor_config->'hotspot') is distinct from 'string'
    or cursor_config->>'hotspot' not in ('tip', 'center')
  ) then
    raise exception 'Choose a valid cursor trail, color, and click point.' using errcode = '22023';
  end if;
  if cursor_config->>'image' is not null and (
    jsonb_typeof(cursor_config->'image') is distinct from 'string'
    or length(cursor_config->>'image') > 6400
    or cursor_config->>'image' !~ '^data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAg[A-Za-z0-9+/]+={0,2}$'
  ) then
    raise exception 'Use a supported custom cursor image.' using errcode = '22023';
  end if;
  if details ? 'typingSpeed' then
    if jsonb_typeof(details->'typingSpeed') is distinct from 'number' then
      raise exception 'Choose a valid typing speed.' using errcode = '22023';
    end if;
    typing_speed := (details->>'typingSpeed')::numeric;
    if typing_speed <> trunc(typing_speed) or typing_speed not between 45 and 180 then
      raise exception 'Choose a valid typing speed.' using errcode = '22023';
    end if;
  end if;
  if details ? 'glows' then
    if jsonb_typeof(details->'glows') is distinct from 'object' then
      raise exception 'Choose valid profile glow settings.' using errcode = '22023';
    end if;
    for glow_part, glow_setting in select key, value from jsonb_each(details->'glows') loop
      if glow_part not in ('name', 'photo', 'badges', 'socials', 'sectionText', 'sectionPanels')
        or jsonb_typeof(glow_setting) is distinct from 'object'
        or jsonb_typeof(glow_setting->'color') is distinct from 'string'
        or glow_setting->>'color' !~ '^#[0-9A-Fa-f]{6}$'
        or jsonb_typeof(glow_setting->'intensity') is distinct from 'number'
      then
        raise exception 'Choose a valid glow color and intensity.' using errcode = '22023';
      end if;
      glow_intensity := (glow_setting->>'intensity')::numeric;
      if glow_intensity <> trunc(glow_intensity) or glow_intensity not between 0 and 100 then
        raise exception 'Choose a glow intensity between 0 and 100.' using errcode = '22023';
      end if;
      clean_glows := clean_glows || jsonb_build_object(glow_part,
        jsonb_build_object('color', lower(glow_setting->>'color'), 'intensity', glow_intensity));
    end loop;
  end if;
  if details ? 'nameGlow' and jsonb_typeof(details->'nameGlow') is distinct from 'boolean' then
    raise exception 'Choose whether to show a name glow.' using errcode = '22023';
  end if;
  if details ? 'nameEffect' and (jsonb_typeof(details->'nameEffect') <> 'string'
    or details->>'nameEffect' not in ('none', 'rainbow', 'particles', 'typing')) then
    raise exception 'Choose a valid name effect.' using errcode = '22023';
  end if;
  foreach control_color in array array['navigationTextColor', 'audioButtonColor', 'audioButtonTextColor'] loop
    if not (details ? control_color) then continue; end if;
    if jsonb_typeof(details->control_color) not in ('string', 'null')
      or (details->>control_color) !~ '^#[0-9A-Fa-f]{6}$'
    then
      raise exception 'Choose a valid control color.' using errcode = '22023';
    end if;
    cleaned := cleaned || jsonb_build_object(control_color, lower(details->>control_color));
  end loop;
  if details ? 'navigationColor' and (
    jsonb_typeof(details->'navigationColor') is distinct from 'string'
    or details->>'navigationColor' !~ '^#[0-9A-Fa-f]{6}$'
  ) then
    raise exception 'Choose a valid navigation bar color.' using errcode = '22023';
  end if;
  if details ? 'visualizerColor' and (
    jsonb_typeof(details->'visualizerColor') is distinct from 'string'
    or details->>'visualizerColor' !~ '^#[0-9A-Fa-f]{6}$'
  ) then
    raise exception 'Choose a valid audio visualizer color.' using errcode = '22023';
  end if;
  if details ? 'visualizerStyle' and (jsonb_typeof(details->'visualizerStyle') <> 'string'
    or details->>'visualizerStyle' not in ('bars', 'dots', 'waveform', 'pulse')) then
    raise exception 'Choose a valid ring style.' using errcode = '22023';
  end if;
  if details ? 'visualizerSensitivity' and (jsonb_typeof(details->'visualizerSensitivity') <> 'string'
    or details->>'visualizerSensitivity' not in ('balanced', 'low', 'high')) then
    raise exception 'Choose a valid sensitivity.' using errcode = '22023';
  end if;
  if details ? 'audioVisualizer' and jsonb_typeof(details->'audioVisualizer') is distinct from 'boolean' then
    raise exception 'Choose whether to show the audio visualizer.' using errcode = '22023';
  end if;
  if details ? 'openingAnimation' and (
    jsonb_typeof(details->'openingAnimation') is distinct from 'string'
    or opening_animation not in ('fade','zoom','slide','slide-down','slide-left','curtain','iris','kon','none')
  ) then
    raise exception 'Choose a valid opening animation.' using errcode = '22023';
  end if;
  if details ? 'sectionIconColor' and (
    jsonb_typeof(details->'sectionIconColor') is distinct from 'string'
    or section_icon_color !~ '^#[0-9A-Fa-f]{6}$'
  ) then
    raise exception 'Choose a valid section icon color.' using errcode = '22023';
  end if;
  if entry_background is not null then
    cleaned := cleaned || jsonb_build_object('entryBackground', lower(entry_background));
  end if;

  if details ? 'emberColor' then
    cleaned := cleaned || jsonb_build_object('emberColor', lower(details->>'emberColor'));
  end if;
  if details ? 'backgroundEffect' then
    cleaned := cleaned || jsonb_build_object('backgroundEffect', details->'backgroundEffect');
  end if;
  if details ? 'nameParticles' then
    cleaned := cleaned || jsonb_build_object('nameParticles', details->'nameParticles');
  end if;
  if details ? 'nameParticleColors' then
    if jsonb_typeof(details->'nameParticleColors') is distinct from 'object' then
      raise exception 'Choose valid particle colors.' using errcode = '22023';
    end if;
    for particle_key, particle_color in select key, value from jsonb_each(details->'nameParticleColors') loop
      if jsonb_typeof(particle_color) is distinct from 'string'
        or particle_color #>> '{}' !~ '^#[0-9A-Fa-f]{6}$'
        or not exists (
          select 1 from dimension_private.cosmetic_catalog()
          where option_path = array['nameParticles'] and option_value = particle_key
        )
      then
        raise exception 'Choose a valid color for each particle preset.' using errcode = '22023';
      end if;
      particle_colors := particle_colors || jsonb_build_object(particle_key, lower(particle_color #>> '{}'));
    end loop;
    cleaned := cleaned || jsonb_build_object('nameParticleColors', particle_colors);
  end if;
  if border_width is not null then
    cleaned := cleaned || jsonb_build_object('profileBorder', jsonb_build_object(
      'style', profile_border->>'style', 'color', lower(profile_border->>'color'), 'width', border_width
    ));
  end if;
  if clean_layout is not null then
    cleaned := cleaned || jsonb_build_object('profileLayout', clean_layout);
  end if;
  if details ? 'cursorSettings' then
    cleaned := cleaned || jsonb_build_object('cursorSettings', jsonb_build_object(
      'trail', cursor_config->>'trail', 'color', lower(cursor_config->>'color'),
      'hotspot', cursor_config->>'hotspot', 'image', cursor_config->>'image'
    ));
  end if;
  if typing_speed is not null then
    cleaned := cleaned || jsonb_build_object('typingSpeed', typing_speed);
  end if;
  if details ? 'glows' then
    cleaned := cleaned || jsonb_build_object('glows', clean_glows);
  end if;
  if details ? 'nameGlow' then
    cleaned := cleaned || jsonb_build_object('nameGlow', details->'nameGlow');
  end if;
  if details ? 'nameEffect' then
    cleaned := cleaned || jsonb_build_object('nameEffect', details->'nameEffect');
  end if;
  if details ? 'navigationColor' then
    cleaned := cleaned || jsonb_build_object('navigationColor', lower(details->>'navigationColor'));
  end if;
  if details ? 'visualizerColor' then
    cleaned := cleaned || jsonb_build_object('visualizerColor', lower(details->>'visualizerColor'));
  end if;
  if details ? 'visualizerStyle' then
    cleaned := cleaned || jsonb_build_object('visualizerStyle', details->'visualizerStyle');
  end if;
  if details ? 'visualizerSensitivity' then
    cleaned := cleaned || jsonb_build_object('visualizerSensitivity', details->'visualizerSensitivity');
  end if;
  if details ? 'audioVisualizer' then
    cleaned := cleaned || jsonb_build_object('audioVisualizer', details->'audioVisualizer');
  end if;
  if opening_animation is not null then
    cleaned := cleaned || jsonb_build_object('openingAnimation', opening_animation);
  end if;

  if section_icon_color is not null then
    cleaned := cleaned || jsonb_build_object('sectionIconColor', lower(section_icon_color));
  end if;

  return cleaned;
end;
$$;

create or replace function dimension_private.cosmetic_catalog()
returns table(cosmetic_id text, option_path text[], option_value text, fallback text)
language sql immutable set search_path = ''
as $$
  select kind || ':' || option_id, string_to_array(kind, '.'), option_id, default_option
  from (values
    ('openingAnimation', 'fade', array['zoom','slide','slide-down','slide-left','curtain','iris','kon']),
    ('backgroundEffect', 'none', array['rain','snow','storm','fog','fireflies','stars']),
    ('nameEffect', 'none', array['rainbow','typing']),
    ('nameParticles', 'none', array['sparkles','embers','dots','hearts','snowflakes','petals','bubbles','fireflies','comets']),
    ('cursorSettings.trail', 'none', array['comet','sparkles','dots','sakura','kanji']),
    ('profileBorder.style', 'none', array['solid','dashed','dotted']),
    ('visualizerStyle', 'bars', array['dots','waveform','pulse'])
  ) as groups(kind, default_option, options)
  cross join lateral unnest(options) as option_id;
$$;

commit;

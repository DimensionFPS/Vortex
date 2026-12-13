-- Preserve the existing profile validator and add a single opt-in cursor preference.
do $migration$
declare
  current_sql text := pg_get_functiondef('dimension_private.clean_profile_controls(jsonb)'::regprocedure);
  old_fragment text := $old$'hotspot', cursor_config->>'hotspot', 'image', cursor_config->>'image'$old$;
  new_fragment text := old_fragment || $new$,
      'hidden', coalesce(cursor_config->'hidden' = 'true'::jsonb, false)$new$;
begin
  if position(new_fragment in current_sql) > 0 then return; end if;
  if cardinality(string_to_array(current_sql, old_fragment)) <> 2 then
    raise exception 'Unexpected cursor settings definition';
  end if;
  execute replace(current_sql, old_fragment, new_fragment);
end;
$migration$;

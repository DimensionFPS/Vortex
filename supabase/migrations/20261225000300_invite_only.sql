begin;

-- Retire public issuance even if an older Pages deployment still has its flag set.
drop function if exists public.vortex_public_signup(text);

create table dimension_private.vortex_join_attempts (
  source_key text not null,
  attempted_at timestamptz not null default clock_timestamp()
);
alter table dimension_private.vortex_join_attempts enable row level security;
revoke all on dimension_private.vortex_join_attempts from public,anon,authenticated;
create index vortex_join_expiry on dimension_private.vortex_join_attempts(attempted_at);
create index vortex_join_source on dimension_private.vortex_join_attempts(source_key,attempted_at);

-- Pages supplies an HMAC of the connecting address. Never store IPs or invite keys.
create function public.vortex_prepare_invited_signup(username text, invite_key text, source_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  cutoff timestamptz;
  proof text;
begin
  if source_key is null or source_key !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid registration source.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(source_key, 8201));
  cutoff := clock_timestamp() - interval '15 minutes';
  delete from dimension_private.vortex_join_attempts a where a.attempted_at <= cutoff;
  if (select count(*) from dimension_private.vortex_join_attempts a
      where a.source_key = $3 and a.attempted_at > cutoff) >= 10 then
    return jsonb_build_object('limited',true);
  end if;
  insert into dimension_private.vortex_join_attempts(source_key) values($3);
  proof := public.dimension_prepare_password_signup(username,invite_key);
  return jsonb_build_object('proof',proof);
end;
$$;
revoke all on function public.vortex_prepare_invited_signup(text,text,text) from public,anon,authenticated;
grant execute on function public.vortex_prepare_invited_signup(text,text,text) to service_role;

-- Bound object counts in addition to each bucket's existing file-size ceiling.
-- Check only inserts. Reads and deletion remain available to accounts above the cap.
create function dimension_private.vortex_upload_allowed(bucket text)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare
  actor text := auth.uid()::text;
  cap integer := case bucket when 'dimension-tracks' then 20
    when 'dimension-avatars' then 32 when 'dimension-section-photos' then 48 end;
begin
  if cap is null then return true; end if;
  if actor is null then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor || ':' || bucket,8202));
  return not exists(select 1 from storage.objects o
    where o.owner_id=actor and o.bucket_id=bucket offset (cap-1) limit 1);
end;
$$;
revoke all on function dimension_private.vortex_upload_allowed(text) from public,anon,authenticated;
grant execute on function dimension_private.vortex_upload_allowed(text) to authenticated;
create policy vortex_member_upload_cap on storage.objects as restrictive for insert to authenticated
  with check (dimension_private.vortex_upload_allowed(bucket_id));

commit;

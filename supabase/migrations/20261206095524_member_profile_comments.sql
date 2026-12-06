begin;

alter table dimension_private.member_profiles
  add column comments_enabled boolean not null default true;

create table dimension_private.member_profile_comments (
  id bigint generated always as identity primary key,
  profile_id uuid not null references dimension_private.member_profiles(owner_id) on delete cascade,
  author_id uuid not null references dimension_private.member_profiles(owner_id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500 and body ~ '[^[:space:]]'),
  created_at timestamptz not null default now()
);
create index member_profile_comments_page on dimension_private.member_profile_comments(profile_id, id desc);
create index member_profile_comments_author on dimension_private.member_profile_comments(author_id);
alter table dimension_private.member_profile_comments enable row level security;
revoke all on dimension_private.member_profile_comments from public, anon, authenticated;

create table dimension_private.member_comment_cooldowns (
  author_id uuid primary key references dimension_private.member_profiles(owner_id) on delete cascade,
  available_at timestamptz not null
);
alter table dimension_private.member_comment_cooldowns enable row level security;
revoke all on dimension_private.member_comment_cooldowns from public, anon, authenticated;

create function public.dimension_profile_comments(profile_username text, before_id bigint default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
  invited boolean := viewer is not null and public.dimension_is_invited();
  target uuid;
  enabled boolean;
  manages boolean;
  has_profile boolean;
  items jsonb := '[]'::jsonb;
  more boolean := false;
begin
  select profile.owner_id, profile.comments_enabled into target, enabled
    from dimension_private.member_profiles profile
    where profile.username = profile_username and profile.published is not null;
  if target is null then return null; end if;

  manages := invited and (viewer = target or public.dimension_is_owner());
  has_profile := invited and exists (
    select 1 from dimension_private.member_profiles where owner_id = viewer and published is not null
  );

  if enabled then
    with matches as (
      select comment.id, comment.body, comment.created_at, author.username,
        coalesce(author.published->>'name', author.username) as author_name,
        author.published is not null as author_published,
        invited and (manages or comment.author_id = viewer) as can_remove
      from dimension_private.member_profile_comments comment
      join dimension_private.member_profiles author on author.owner_id = comment.author_id
      where comment.profile_id = target and comment.id < coalesce(before_id, 9223372036854775807)
      order by comment.id desc
      limit 21
    ), page as (
      select *, row_number() over(order by id desc) as item_number from matches
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', id::text, 'body', body, 'created_at', created_at, 'author_username', username,
      'author_name', author_name, 'author_published', author_published, 'can_remove', can_remove
    ) order by id desc) filter (where item_number <= 20), '[]'::jsonb), count(*) > 20
    into items, more
    from page;
  end if;

  return jsonb_build_object('enabled', enabled, 'can_manage', manages, 'can_post', enabled and has_profile,
    'signed_in', viewer is not null, 'needs_profile', invited and not has_profile, 'items', items, 'more', more);
end;
$$;

create function public.dimension_add_profile_comment(profile_username text, comment_body text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  author uuid := (select auth.uid());
  target uuid;
  enabled boolean;
  message text := regexp_replace(comment_body, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  current_time_value timestamptz := clock_timestamp();
begin
  if author is null or not public.dimension_is_invited() then
    raise exception 'Sign in with an invited account to comment.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from dimension_private.member_profiles where owner_id = author and published is not null
  ) then
    raise exception 'Publish your profile before posting a comment.' using errcode = '42501';
  end if;
  if message is null or char_length(message) not between 1 and 500 then
    raise exception 'Enter a comment between 1 and 500 characters.' using errcode = '22023';
  end if;

  select profile.owner_id, profile.comments_enabled into target, enabled
    from dimension_private.member_profiles profile
    where profile.username = profile_username and profile.published is not null
    for share;
  if target is null or not enabled then
    raise exception 'Comments are turned off on this profile.' using errcode = '42501';
  end if;

  insert into dimension_private.member_comment_cooldowns as cooldown (author_id, available_at)
    values (author, current_time_value + interval '10 seconds')
    on conflict (author_id) do update set available_at = excluded.available_at
    where cooldown.available_at <= current_time_value;
  if not found then
    raise exception 'Wait 10 seconds between comments.' using errcode = '22023';
  end if;

  insert into dimension_private.member_profile_comments(profile_id, author_id, body)
    values (target, author, message);
end;
$$;

create function public.dimension_remove_profile_comment(profile_username text, comment_id bigint)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
  moderator boolean;
begin
  if viewer is null or not public.dimension_is_invited() then
    raise exception 'Sign in with an invited account to remove a comment.' using errcode = '42501';
  end if;

  moderator := public.dimension_is_owner();
  delete from dimension_private.member_profile_comments comment
  using dimension_private.member_profiles profile
  where profile.username = profile_username and profile.owner_id = comment.profile_id
    and comment.id = comment_id and (moderator or viewer in (comment.profile_id, comment.author_id));
  return found;
end;
$$;

create function public.dimension_set_profile_comments(profile_username text, enabled boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
  moderator boolean;
begin
  if viewer is null or not public.dimension_is_invited() then
    raise exception 'Sign in with an invited account to manage comments.' using errcode = '42501';
  end if;
  if enabled is null then
    raise exception 'Choose whether to enable comments.' using errcode = '22023';
  end if;

  moderator := public.dimension_is_owner();
  update dimension_private.member_profiles profile set comments_enabled = enabled
    where profile.username = profile_username and profile.published is not null
      and (profile.owner_id = viewer or moderator);
  if not found then
    raise exception 'Only the profile owner can manage comments.' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.dimension_profile_comments(text,bigint),
  public.dimension_add_profile_comment(text,text), public.dimension_remove_profile_comment(text,bigint),
  public.dimension_set_profile_comments(text,boolean) from public, anon, authenticated;
grant execute on function public.dimension_profile_comments(text,bigint) to anon, authenticated;
grant execute on function public.dimension_add_profile_comment(text,text),
  public.dimension_remove_profile_comment(text,bigint), public.dimension_set_profile_comments(text,boolean) to authenticated;

commit;

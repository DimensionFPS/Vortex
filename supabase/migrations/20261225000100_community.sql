begin;

create table dimension_private.vortex_directory (
  member uuid primary key references auth.users on delete cascade,
  listed boolean not null default false,
  suspended boolean not null default false,
  changed timestamptz not null default now()
);
create table dimension_private.vortex_blocks (
  member uuid references auth.users on delete cascade,
  blocked uuid references auth.users on delete cascade,
  primary key(member, blocked), check(member <> blocked)
);
create table dimension_private.vortex_bookmarks (
  member uuid references auth.users on delete cascade,
  saved uuid references auth.users on delete cascade,
  primary key(member,saved), check(member<>saved)
);
alter table dimension_private.vortex_bookmarks enable row level security;
revoke all on dimension_private.vortex_bookmarks from public,anon,authenticated;
create table dimension_private.vortex_reports (
  id bigint generated always as identity primary key,
  reporter uuid references auth.users on delete set null,
  target uuid references auth.users on delete cascade,
  comment_ref bigint,
  evidence text,
  reason text not null check(length(reason) between 3 and 500),
  created timestamptz not null default now()
);
create index vortex_report_rate on dimension_private.vortex_reports(reporter, created);
alter table dimension_private.vortex_directory enable row level security;
alter table dimension_private.vortex_blocks enable row level security;
alter table dimension_private.vortex_reports enable row level security;
revoke all on dimension_private.vortex_directory, dimension_private.vortex_blocks,
  dimension_private.vortex_reports from public, anon, authenticated;

create function dimension_private.vortex_blocked(a uuid,b uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(select from dimension_private.vortex_blocks
    where (member=a and blocked=b) or (member=b and blocked=a));
$$;
revoke all on function dimension_private.vortex_blocked(uuid,uuid) from public,anon,authenticated;

create function public.vortex_community(action text default 'settings', profile_username text default null,
  subject text default null, reference bigint default null, detail text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  destination uuid;
  snapshot text;
  ticket dimension_private.vortex_reports%rowtype;
begin
  if actor is null or public.dimension_is_invited() is not true then
    raise exception 'Sign in with an active account.';
  end if;
  if action in ('queue','dismiss','delist','remove','restore') then
    if public.dimension_is_owner() is not true then raise exception 'Owner only.'; end if;
    if action='queue' then
      return jsonb_build_object('reports', (select jsonb_agg(r) from (
        select t.id::text, p.username, t.reason, t.created, t.evidence, t.comment_ref is not null as is_comment
        from dimension_private.vortex_reports t
        join dimension_private.member_profiles p on p.owner_id=t.target
        order by t.id limit 50) r),
        'suspended', (select jsonb_agg(p.username) from dimension_private.vortex_directory d
          join dimension_private.member_profiles p on p.owner_id=d.member where d.suspended));
    end if;
    if action='restore' then
      update dimension_private.vortex_directory set suspended=false
        where member=(select owner_id from dimension_private.member_profiles where username=subject);
      return '{}'::jsonb;
    end if;
    select * into strict ticket from dimension_private.vortex_reports where id=reference for update;
    if action='remove' then
      delete from dimension_private.member_profile_comments
        where id=ticket.comment_ref and profile_id=ticket.target;
    elsif action='delist' then
      insert into dimension_private.vortex_directory(member,suspended) values(ticket.target,true)
        on conflict(member) do update set suspended=true, listed=false;
    end if;
    delete from dimension_private.vortex_reports where id=reference;
    return '{}'::jsonb;
  elsif action='export' then
    return jsonb_build_object('profile',public.dimension_my_profile(),
      'socials',public.dimension_my_socials(),
      'preferences',public.vortex_community('settings'),
      'comments',(select jsonb_agg(jsonb_build_object('text',c.body,'created',c.created_at,'profile',p.username))
        from dimension_private.member_profile_comments c join dimension_private.member_profiles p on c.profile_id=p.owner_id
        where c.author_id=actor),
      'reports',(select jsonb_agg(jsonb_build_object('reason',reason,'created',created))
        from dimension_private.vortex_reports where reporter=actor));
  elsif action='explore' then
    return coalesce((select jsonb_agg(rowdata) from (
      select p.username, left(p.published->>'name',60) as name
      from dimension_private.vortex_directory d join dimension_private.member_profiles p on p.owner_id=d.member
      where d.listed and not d.suspended and p.published is not null
        and not dimension_private.vortex_blocked(actor,d.member)
        and dimension_private.has_member_access(d.member)
      order by d.changed desc limit 60) rowdata),'[]'::jsonb);
  elsif action in ('list','unlist') then
    insert into dimension_private.vortex_directory(member,listed) values(actor,action='list')
      on conflict(member) do update set listed=excluded.listed, changed=now()
      where not dimension_private.vortex_directory.suspended or not excluded.listed;
    if not found then raise exception 'Listing is suspended.'; end if;
  elsif action in ('block','unblock','report','bookmark','forget') then
    select owner_id into destination from dimension_private.member_profiles
      where username=coalesce(subject,profile_username) and (published is not null or action in ('unblock','forget'));
    if destination is null or (destination=actor and (action<>'report' or reference is null)) then raise exception 'Choose another published member.'; end if;
    if action='bookmark' then
      if dimension_private.vortex_blocked(actor,destination) then raise exception 'Unavailable.'; end if;
      insert into dimension_private.vortex_bookmarks values(actor,destination) on conflict do nothing;
    elsif action='forget' then
      delete from dimension_private.vortex_bookmarks where member=actor and saved=destination;
    elsif action='block' then
      delete from dimension_private.vortex_bookmarks where member=actor and saved=destination;
      insert into dimension_private.vortex_blocks values(actor,destination) on conflict do nothing;
    elsif action='unblock' then
      delete from dimension_private.vortex_blocks where member=actor and blocked=destination;
    else
      perform pg_advisory_xact_lock(hashtext(actor::text));
      if (select count(*) from dimension_private.vortex_reports where reporter=actor and created>now()-interval '1 hour') >= 5
        or exists(select from dimension_private.vortex_reports where reporter=actor and target=destination
          and comment_ref is not distinct from reference) then raise exception 'Already reported or hourly limit reached.'; end if;
      if reference is not null then
        select body into strict snapshot from dimension_private.member_profile_comments
          where id=reference and profile_id=destination and author_id<>actor;
      end if;
      insert into dimension_private.vortex_reports(reporter,target,comment_ref,evidence,reason)
        values(actor,destination,reference,snapshot,btrim(detail));
    end if;
    return '{}'::jsonb;
  elsif action is distinct from 'settings' then raise exception 'Unknown action.';
  end if;
  return jsonb_build_object('listed',exists(select from dimension_private.vortex_directory where member=actor and listed and not suspended),
    'bookmarks',(select jsonb_agg(p.username order by p.username) from dimension_private.vortex_bookmarks b
      join dimension_private.member_profiles p on p.owner_id=b.saved where b.member=actor and p.published is not null
      and not dimension_private.vortex_blocked(actor,b.saved)),
    'blocked',(select jsonb_agg(p.username order by p.username) from dimension_private.vortex_blocks b
      join dimension_private.member_profiles p on p.owner_id=b.blocked where b.member=actor));
end;
$$;
revoke all on function public.vortex_community(text,text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.vortex_community(text,text,text,bigint,text) to authenticated;

create or replace function public.dimension_profile_comments(profile_username text, before_id bigint default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
  invited boolean := viewer is not null and public.dimension_is_invited();
  target uuid;
  manages boolean;
  has_profile boolean;
  items jsonb := '[]'::jsonb;
  more boolean := false;
begin
  select profile.owner_id into target
    from dimension_private.member_profiles profile
    where profile.username = profile_username and profile.published is not null
      and profile.published->'showComments' is distinct from 'false'::jsonb;
  if target is null then return null; end if;

  manages := invited and (viewer = target or public.dimension_is_owner());
  has_profile := invited and exists (
    select 1 from dimension_private.member_profiles where owner_id = viewer and published is not null
  );

  with matches as (
    select comment.id, comment.body, comment.created_at, author.username,
      coalesce(author.published->>'name', author.username) as author_name,
      author.published is not null as author_published,
      author.published->>'avatar' as author_avatar,
      invited and (manages or comment.author_id = viewer) as can_remove
    from dimension_private.member_profile_comments comment
    join dimension_private.member_profiles author on author.owner_id = comment.author_id
    where (manages or not dimension_private.vortex_blocked(viewer,comment.author_id)) and comment.profile_id = target and comment.id < coalesce(before_id, 9223372036854775807)
    order by comment.id desc
    limit 21
  ), page as (
    select *, row_number() over(order by id desc) as item_number from matches
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id::text, 'body', body, 'created_at', created_at, 'author_username', username,
    'author_name', author_name, 'author_published', author_published, 'author_avatar', author_avatar,
    'can_remove', can_remove
  ) order by id desc) filter (where item_number <= 20), '[]'::jsonb), count(*) > 20
  into items, more
  from page;

  return jsonb_build_object('enabled', true, 'can_manage', manages, 'can_post', has_profile and not dimension_private.vortex_blocked(viewer,target),
    'signed_in', viewer is not null, 'needs_profile', invited and not has_profile, 'items', items, 'more', more);
end;
$$;

create or replace function public.dimension_add_profile_comment(profile_username text, comment_body text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  author uuid := (select auth.uid());
  target uuid;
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

  select profile.owner_id into target
    from dimension_private.member_profiles profile
    where profile.username = profile_username and profile.published is not null
      and profile.published->'showComments' is distinct from 'false'::jsonb
    for share;
  if target is null or dimension_private.vortex_blocked(author,target) then
    raise exception 'Comments are unavailable on this profile.' using errcode = '42501';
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

commit;

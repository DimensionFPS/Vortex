begin;

alter table dimension_private.vortex_reports
  add column comment_author uuid references auth.users(id) on delete set null,
  add column author_handle text;

-- Recover old reports only when the original comment still exists on that page.
update dimension_private.vortex_reports r set comment_author=c.author_id, author_handle=p.username
from dimension_private.member_profile_comments c
join dimension_private.member_profiles p on p.owner_id=c.author_id
where r.comment_ref=c.id and r.target=c.profile_id;

-- Keep short-lived submission counters separate from the moderation evidence.
create table dimension_private.vortex_report_events (
  reporter uuid not null references auth.users(id) on delete cascade,
  target uuid not null,
  comment_ref bigint,
  submitted timestamptz not null default clock_timestamp()
);
alter table dimension_private.vortex_report_events enable row level security;
revoke all on dimension_private.vortex_report_events from public,anon,authenticated;
create index vortex_events_by_reporter on dimension_private.vortex_report_events(reporter,submitted);
create index vortex_events_expiry on dimension_private.vortex_report_events(submitted);
insert into dimension_private.vortex_report_events
  select reporter,target,comment_ref,created from dimension_private.vortex_reports
  where reporter is not null and created > now()-interval '1 hour';

create or replace function public.vortex_community(action text default 'settings', profile_username text default null,
  subject text default null, reference bigint default null, detail text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  destination uuid;
  snapshot text;
  writer uuid;
  handle text;
  cutoff timestamptz;
  ticket dimension_private.vortex_reports%rowtype;
begin
  if actor is null or public.dimension_is_invited() is not true then
    raise exception 'Sign in with an active account.';
  end if;
  if action in ('queue','dismiss','delist','remove','restore') then
    if public.dimension_is_owner() is not true then raise exception 'Owner only.'; end if;
    if action='queue' then
      return jsonb_build_object('reports', (select jsonb_agg(r) from (
        select t.id::text, p.username, t.author_handle, t.reason, t.created, t.evidence, t.comment_ref is not null as is_comment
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
    if (action='remove' and ticket.comment_ref is null) or
       (action='delist' and ticket.comment_ref is not null) then
      raise exception 'That decision does not match this report.';
    end if;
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
  elsif action in ('explore','random') then
    return coalesce((select jsonb_agg(rowdata) from (
      select p.username, left(p.published->>'name',60) as name
      from dimension_private.vortex_directory d join dimension_private.member_profiles p on p.owner_id=d.member
      where d.listed and not d.suspended and p.published is not null
        and not dimension_private.vortex_blocked(actor,d.member)
        and dimension_private.has_member_access(d.member)
      order by case when action='random' then random() end, d.changed desc, d.member
      limit (case when action='random' then 1 else 60 end)
      offset (case when action='random' then 0 else greatest(0,coalesce(reference,0)) end)) rowdata),'[]'::jsonb);
  elsif action in ('list','unlist') then
    insert into dimension_private.vortex_directory(member,listed) values(actor,action='list')
      on conflict(member) do update set listed=excluded.listed,
        changed=case when dimension_private.vortex_directory.listed=excluded.listed
          then dimension_private.vortex_directory.changed else now() end
      where not dimension_private.vortex_directory.suspended or not excluded.listed;
    if not found then raise exception 'Listing is suspended.'; end if;
  elsif action in ('block','unblock','report','bookmark','forget') then
    if action='block' and reference is not null then
      -- A visible comment is enough to block its writer, even after unpublishing.
      select c.author_id into destination
        from dimension_private.member_profile_comments c
        join dimension_private.member_profiles page on page.owner_id=c.profile_id
        join dimension_private.member_profiles author on author.owner_id=c.author_id
        where c.id=reference and page.username=profile_username and author.username=subject
          and page.published is not null and page.published->'showComments' is distinct from 'false'::jsonb;
    else
      select owner_id into destination from dimension_private.member_profiles
        where username=coalesce(subject,profile_username) and (published is not null or action in ('unblock','forget'));
    end if;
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
      cutoff := clock_timestamp()-interval '1 hour';
      delete from dimension_private.vortex_report_events where submitted<=cutoff;
      if (select count(*) from dimension_private.vortex_report_events where reporter=actor) >= 5
        or exists(select from dimension_private.vortex_report_events where reporter=actor and target=destination
          and comment_ref is not distinct from reference)
        or exists(select from dimension_private.vortex_reports where reporter=actor and target=destination
          and comment_ref is not distinct from reference) then
        raise exception 'Already reported or hourly limit reached.';
      end if;
      if reference is not null then
        select c.body,c.author_id,p.username into snapshot,writer,handle
          from dimension_private.member_profile_comments c
          join dimension_private.member_profiles p on p.owner_id=c.author_id
          where c.id=reference and c.profile_id=destination and c.author_id<>actor;
        if not found then raise exception 'This comment cannot be reported.'; end if;
      end if;
      insert into dimension_private.vortex_reports(reporter,target,comment_ref,evidence,reason,comment_author,author_handle)
        values(actor,destination,reference,snapshot,btrim(detail),writer,handle);
      insert into dimension_private.vortex_report_events(reporter,target,comment_ref)
        values(actor,destination,reference);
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

commit;

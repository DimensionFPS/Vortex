begin;

-- A reward is a snapshot. Retiring a definition never removes earned access.
create table dimension_private.milestones (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 48),
  description text not null default '' check (length(description) <= 240),
  metric text not null check (metric in ('publish','links','songs','socials','manual')),
  goal int not null check (goal between 1 and 100),
  rarity text not null check (rarity in ('Common','Uncommon','Rare','Epic','Legendary','Mythic')),
  icon text not null check (icon in ('star','diamond','heart','layers','play')),
  effects text[] not null default '{}',
  enabled boolean not null default false,
  secret boolean not null default false,
  ends_at timestamptz,
  retired boolean not null default false
);
create table dimension_private.milestone_awards (
  member uuid references dimension_private.member_profiles(owner_id) on delete cascade,
  milestone uuid references dimension_private.milestones(id),
  prize jsonb not null,
  earned timestamptz not null default now(),
  revoked boolean not null default false,
  pinned boolean not null default false,
  primary key(member,milestone)
);
create index milestone_recipients on dimension_private.milestone_awards(milestone);
alter table dimension_private.milestones enable row level security;
alter table dimension_private.milestone_awards enable row level security;
revoke all on dimension_private.milestones, dimension_private.milestone_awards from public,anon,authenticated;

create function dimension_private.milestone_progress(person uuid, page jsonb, kind text)
returns int language sql stable set search_path = '' as $$
  select case when page is null then 0
    when kind='publish' then 1
    when kind='links' then coalesce(jsonb_array_length(page->'customLinks'),0)
    when kind='songs' and page#>>'{musicAlbum,enabled}'='true'
      then coalesce(jsonb_array_length(page#>'{musicAlbum,tracks}'),0)
    when kind='socials' then (select count(*)::int from dimension_private.social_connections where owner_id=person)
    else 0 end
$$;

create function dimension_private.award_milestones() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.published is not null and (tg_op='INSERT' or new.published is distinct from old.published) then
    insert into dimension_private.milestone_awards(member,milestone,prize)
    select new.owner_id,m.id,to_jsonb(m) from dimension_private.milestones m
    where m.enabled and not m.retired and (m.ends_at is null or m.ends_at>now())
      and dimension_private.milestone_progress(new.owner_id,new.published,m.metric)>=m.goal
    on conflict do nothing;
  end if;
  return new;
end;
$$;
create trigger award_milestones after insert or update of published on dimension_private.member_profiles
for each row execute function dimension_private.award_milestones();

create or replace function dimension_private.locked_cosmetics(member uuid)
returns text[] language sql stable set search_path = '' as $$
  select coalesce(array_agg(r.cosmetic_id order by r.cosmetic_id),'{}'::text[])
  from dimension_private.cosmetic_rules r where r.exclusive
    and not exists (select 1 from dimension_private.cosmetic_grants g
      where g.cosmetic_id=r.cosmetic_id and g.member_id=$1)
    and not exists (select 1 from dimension_private.milestone_awards a
      where a.member=$1 and not a.revoked and (a.prize->'effects') ? r.cosmetic_id)
$$;

create or replace function dimension_private.profile_badges(target_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'badges',coalesce((select jsonb_agg(badge order by badge)
      from dimension_private.member_badges where member_id=target_id),'[]'::jsonb),
    'memberSince',(account.created_at at time zone 'UTC')::date,
    'achievementPins',coalesce((select jsonb_agg(jsonb_build_object(
      'title',prize->>'title','rarity',prize->>'rarity','icon',prize->>'icon') order by earned,milestone)
      from dimension_private.milestone_awards where member=target_id and pinned and not revoked),'[]'::jsonb))
  from auth.users account where account.id=target_id
$$;

create function public.vortex_achievements(pin uuid default null, show_pin boolean default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  person uuid := auth.uid();
  page jsonb;
begin
  if person is null or not public.dimension_is_invited() then raise exception 'Sign in first'; end if;
  select published into page from dimension_private.member_profiles where owner_id=person;
  if pin is not null then
    perform 1 from dimension_private.member_profiles where owner_id=person for update;
    if show_pin and (select count(*) from dimension_private.milestone_awards
      where member=person and pinned and milestone<>pin)>=5 then raise exception 'Show up to five achievements.'; end if;
    update dimension_private.milestone_awards set pinned=show_pin
      where member=person and milestone=pin and not revoked;
    if not found then raise exception 'Unavailable reward'; end if;
  end if;
  return jsonb_build_object('pins',dimension_private.profile_badges(person)->'achievementPins',
    'locked',dimension_private.locked_cosmetics(person),
    'items',coalesce((select jsonb_agg(
      case when a.earned is not null then a.prize || jsonb_build_object('earned',a.earned,'pinned',a.pinned)
        when m.secret then jsonb_build_object('secret',true)
        else to_jsonb(m) || jsonb_build_object('progress',dimension_private.milestone_progress(person,page,m.metric)) end
      order by a.earned desc nulls last,m.title)
      from dimension_private.milestones m left join dimension_private.milestone_awards a
        on a.milestone=m.id and a.member=person
      where not coalesce(a.revoked,false) and (a.earned is not null or
        (m.enabled and not m.retired and (m.ends_at is null or m.ends_at>now())))),'[]'::jsonb));
end;
$$;

create function public.vortex_manage_achievements(op text, payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  key_id uuid := nullif(payload->>'id','')::uuid;
  person uuid;
  m dimension_private.milestones;
  chosen text[];
begin
  perform dimension_private.require_member_owner();
  if op='save' then
    chosen := array(select distinct jsonb_array_elements_text(payload->'effects'));
    if exists(select 1 from unnest(chosen) as e(id) where not exists
      (select 1 from dimension_private.cosmetic_rules r where r.cosmetic_id=e.id and r.exclusive))
      then raise exception 'Choose exclusive effects from Cosmetic access.' using errcode='22023'; end if;
    insert into dimension_private.milestones as t(id,title,description,metric,goal,rarity,icon,effects,enabled,secret,ends_at)
      values(coalesce(key_id,gen_random_uuid()),trim(payload->>'title'),payload->>'description',payload->>'metric',
        (payload->>'goal')::int,payload->>'rarity',payload->>'icon',chosen,(payload->>'enabled')::boolean,
        (payload->>'secret')::boolean,nullif(payload->>'ends_at','')::timestamptz)
      on conflict(id) do update set title=excluded.title,description=excluded.description,metric=excluded.metric,
        goal=excluded.goal,rarity=excluded.rarity,icon=excluded.icon,effects=excluded.effects,
        enabled=excluded.enabled,secret=excluded.secret,ends_at=excluded.ends_at
      returning * into m;
    if m.enabled and not m.retired and (m.ends_at is null or m.ends_at>now()) and (payload->>'backfill')::boolean then
      insert into dimension_private.milestone_awards(member,milestone,prize)
      select p.owner_id,m.id,to_jsonb(m) from dimension_private.member_profiles p
      where dimension_private.milestone_progress(p.owner_id,p.published,m.metric)>=m.goal
      on conflict do nothing;
    end if;
  elsif op='retire' then
    update dimension_private.milestones set retired=true,enabled=false where id=key_id;
  elsif op in ('grant','revoke') then
    select * into strict m from dimension_private.milestones where id=key_id;
    select owner_id into strict person from dimension_private.member_profiles where username=lower(payload->>'username');
    insert into dimension_private.milestone_awards(member,milestone,prize,revoked)
    values(person,key_id,to_jsonb(m),op='revoke')
    on conflict(member,milestone) do update set revoked=excluded.revoked,
      pinned=case when excluded.revoked then false else milestone_awards.pinned end;
  elsif op='recipients' then
    return coalesce((select jsonb_agg(p.username order by p.username) from dimension_private.milestone_awards a
      join dimension_private.member_profiles p on p.owner_id=a.member where a.milestone=key_id and not a.revoked),'[]'::jsonb);
  elsif op<>'list' then raise exception 'Unknown operation';
  end if;
  return jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(d) order by d.retired,d.title)
    from dimension_private.milestones d),'[]'::jsonb),
    'effects',coalesce((select jsonb_agg(cosmetic_id order by cosmetic_id) from dimension_private.cosmetic_rules where exclusive),'[]'::jsonb));
end;
$$;
revoke all on function dimension_private.milestone_progress(uuid,jsonb,text),dimension_private.award_milestones(),
  public.vortex_achievements(uuid,boolean),public.vortex_manage_achievements(text,jsonb) from public,anon,authenticated;
grant execute on function public.vortex_achievements(uuid,boolean),public.vortex_manage_achievements(text,jsonb) to authenticated;
commit;

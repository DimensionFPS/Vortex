begin;

alter table dimension_private.member_badges
  drop constraint member_badges_badge_check,
  add constraint member_badges_badge_check check (badge in ('owner', 'staff', 'dev', 'trusted', 'friend', 'og-beta', 'creator', 'contributor', 'supporter', 'event-winner'));

create or replace function public.dimension_owner_set_badge(profile_username text, badge_id text, assigned boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  target_id uuid;
begin
  perform dimension_private.require_member_owner();
  if badge_id is null or badge_id not in ('owner', 'staff', 'dev', 'trusted', 'friend', 'og-beta', 'creator', 'contributor', 'supporter', 'event-winner') or assigned is null then
    raise exception 'Choose a supported badge.' using errcode = '22023';
  end if;
  select owner_id into target_id from dimension_private.member_profiles where username = profile_username;
  if not found then
    raise exception 'Member profile not found.' using errcode = '22023';
  end if;
  if assigned then
    insert into dimension_private.member_badges (member_id, badge)
    values (target_id, badge_id) on conflict do nothing;
  else
    delete from dimension_private.member_badges where member_id = target_id and badge = badge_id;
  end if;
end;
$$;

commit;

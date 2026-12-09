alter table dimension_private.member_profiles
  add constraint member_profiles_username_site_route_check
  check (username not in ('api', 'editor', 'images', 'index', 'legal', 'members', 'sign-in', 'sign-up'));

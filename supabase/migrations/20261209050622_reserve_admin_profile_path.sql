alter table dimension_private.member_profiles
  add constraint member_profiles_username_admin_route_check
  check (username <> 'admin');

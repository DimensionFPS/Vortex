import { isProfileUsername, redirectPath } from '../_shared/profile-routes.js';

function redirectProfile({ request, params }) {
  if (!isProfileUsername(params.username)) return new Response('Profile not found.', { status: 404 });
  return redirectPath(request, '/' + params.username, 308);
}

export const onRequestGet = redirectProfile;
export const onRequestHead = redirectProfile;

const reserved = new Set(['admin', 'api', 'dimension', 'editor', 'images', 'index', 'legal', 'members', 'sign-in', 'sign-up']);

export function isProfileUsername(value) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{2,23}$/.test(value) && !reserved.has(value);
}

export function redirectPath(request, path, status) {
  const destination = new URL(request.url);
  destination.pathname = path;
  return Response.redirect(destination, status);
}

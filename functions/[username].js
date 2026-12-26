import { isProfileUsername, redirectPath } from './_shared/profile-routes.js';
import {isMedia,keyFor} from './_shared/media.js';
import {serve} from './api/background.js';
const avatarPattern = /^[a-f0-9-]{36}\.(jpg|png|webp|gif)$/;
const avatarTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const brandImage = '/images/vortex-link-preview.png';

async function publishedProfile(env, username) {
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return null;

  const url = new URL('/rest/v1/rpc/dimension_public_profile', env.SUPABASE_URL);
  url.searchParams.set('profile_username', username);
  const result = await fetch(url, {
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY },
    cache: 'no-store',
    signal: AbortSignal.timeout(2500)
  });
  return result.ok ? result.json() : null;
}

function unavailable(status) {
  return new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function shareAvatar(env, request, username, avatar) {
  if (!avatarPattern.test(avatar)) return unavailable(404);

  try {
    const profile = await publishedProfile(env, username);
    if (profile?.avatar !== avatar) return unavailable(404);
    if (isMedia(avatar)) return await serve(request,env.MEMBER_BACKGROUNDS,keyFor(avatar));
    const object = new URL('/storage/v1/object/dimension-avatars/' + avatar, env.SUPABASE_URL);
    const upstream = await fetch(object, {
      method: request.method,
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY },
      cache: 'no-store',
      signal: AbortSignal.timeout(4000)
    });
    const type = upstream.headers.get('Content-Type');
    if (!upstream.ok || !avatarTypes.has(type)) return unavailable(upstream.status >= 500 ? 502 : 404);

    return new Response(upstream.body, {
      headers: { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
    });
  } catch {
    return unavailable(502);
  }
}

function escapeAttribute(value) {
  const escapes = { '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;', "'": '&#39;' };
  return value.replace(/[&"<>'`]/g, character => escapes[character] ?? '&#96;');
}

function previewMetadata(profile, url) {
  const image = new URL(brandImage, url);
  const title = profile.name.trim() + ' | Vortex';
  const description = 'View this member profile on Vortex.';
  let imageUrl = image.href;
  if (typeof profile.avatar === 'string' && avatarPattern.test(profile.avatar)) {
    const avatarUrl = new URL(url);
    avatarUrl.searchParams.set('share-avatar', profile.avatar);
    imageUrl = avatarUrl.href;
  }

  const openGraph = {
    'og:type': 'profile',
    'og:url': url.href,
    'og:title': title,
    'og:description': description,
    'og:image': imageUrl
  };
  return [
    ...Object.entries(openGraph).map(([property, value]) => `<meta property="${property}" content="${escapeAttribute(value)}">`),
    '<meta name="twitter:card" content="summary">',
    `<meta name="twitter:image" content="${escapeAttribute(imageUrl)}">`
  ].join('\n');
}

async function serveProfile({ env, request, params, next }) {
  const url = new URL(request.url);
  const username = params.username;
  if (username === 'members') return redirectPath(request, '/editor', 302);
  if (!isProfileUsername(username)) return next();

  const profilePath = '/' + username;
  if (url.pathname !== profilePath) return redirectPath(request, profilePath, 308);
  const avatar = url.searchParams.get('share-avatar');
  if (avatar !== null) return shareAvatar(env, request, username, avatar);

  const page = await env.ASSETS.fetch(new Request(new URL('/members/profile', url), { method: request.method }));
  if (!page.ok || request.method === 'HEAD') return page;

  const headers = new Headers(page.headers);
  headers.append('Vary', 'Sec-Fetch-Mode, Sec-Fetch-Dest');

  // Keep browser navigations on the existing fast client-side profile loader.
  if (request.headers.get('Sec-Fetch-Mode') === 'navigate' &&
    request.headers.get('Sec-Fetch-Dest') === 'document') {
    return new Response(page.body, { status: page.status, headers });
  }

  const profile = await publishedProfile(env, username).catch(() => null);
  if (typeof profile?.name !== 'string' || !profile.name.trim()) {
    return new Response(page.body, { status: page.status, headers });
  }

  const canonical = new URL(profilePath, url);
  const html = (await page.text()).replace('</head>', () => previewMetadata(profile, canonical) + '\n</head>');
  headers.set('Cache-Control', 'private, no-store');
  for (const header of ['Content-Encoding', 'Content-Length', 'ETag', 'Last-Modified']) headers.delete(header);
  return new Response(html, { status: page.status, headers });
}

export const onRequestGet = serveProfile;
export const onRequestHead = serveProfile;

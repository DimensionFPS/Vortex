import {isMedia,keyFor} from '../_shared/media.js';
import { isProfileUsername } from '../_shared/profile-routes.js';
import { serve as serveBackground } from './background.js';

const tokenPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const noStore = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };
const types = {
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp3: 'audio/mpeg'
};

function error(status) {
  return new Response(null, { status, headers: noStore });
}

function mediaBucket(profile, kind, path) {
  const songs = profile.musicAlbum?.enabled ? profile.musicAlbum.tracks || [] : [];
  if (kind === 'avatar' && (profile.avatar === path || songs.some(song => song.cover === path))) return 'dimension-avatars';
  if (kind === 'track' && (profile.track === path || songs.some(song => song.track === path))) return 'dimension-tracks';
  if (kind === 'photo' && profile.sections?.some(section => section.photo?.path === path)) return 'dimension-section-photos';
  return null;
}

async function preview({ request, env }) {
  const query = new URL(request.url).searchParams;
  const username = query.get('profile');
  const kind = query.get('kind');
  const token = request.headers.get('X-Preview-Token') || (kind && query.get('token'));
  if (!isProfileUsername(username) || !tokenPattern.test(token || '')) return error(404);
  const key = env.SUPABASE_SERVER_KEY?.trim();
  if (!key || !env.SUPABASE_URL) return error(503);
  const headers = { apikey: key };
  if (!key.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + key;

  try {
    const rpc = new URL('/rest/v1/rpc/dimension_read_profile_preview', env.SUPABASE_URL);
    const result = await fetch(rpc, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile_username: username, preview_token: token }),
      redirect: 'manual', signal: AbortSignal.timeout(6500)
    });
    if (!result.ok) return error(503);
    const profile = await result.json();
    if (!profile) return error(404);
    if (!kind) {
      return request.method === 'HEAD' ? new Response(null, { headers: noStore }) : Response.json(profile, { headers: noStore });
    }

    const path = query.get('asset');
    if (!path || path.length > 128 || !/^[a-f0-9-]+(?:\/[a-f0-9-]+)?\.[a-z0-9]+$/.test(path)) return error(404);
    if (kind === 'background') {
      if (!env.MEMBER_BACKGROUNDS || profile.background !== path || !/\.(png|gif|mp4)$/.test(path)) return error(404);
      const response = await serveBackground(request, env.MEMBER_BACKGROUNDS, path);
      const outgoing = new Headers(response.headers);
      for (const [name, value] of Object.entries(noStore)) outgoing.set(name, value);
      return new Response(response.body, { status: response.status, headers: outgoing });
    }
    const type = types[path.split('.').at(-1)];
    const bucket = mediaBucket(profile, kind, path);
    if (!bucket || !type) return error(404);
    if (isMedia(path)) {
      const result=await serveBackground(request,env.MEMBER_BACKGROUNDS,keyFor(path));
      const headers=new Headers(result.headers);
      for (const [name,value] of Object.entries(noStore)) headers.set(name,value);
      return new Response(result.body,{status:result.status,headers});
    }
    const resource = path.split('/').map(encodeURIComponent).join('/');
    const url = new URL('/storage/v1/object/' + bucket + '/' + resource, env.SUPABASE_URL);
    const range = request.headers.get('Range');
    const media = await fetch(url, {
      method: request.method, headers: range ? { ...headers, Range: range } : headers,
      redirect: 'manual', signal: AbortSignal.timeout(90000)
    });
    const outgoing = new Headers({ ...noStore, 'Content-Type': type });
    for (const name of ['Content-Length','Content-Range','Accept-Ranges']) {
      if (media.headers.has(name)) outgoing.set(name, media.headers.get(name));
    }
    if (!media.ok && media.status !== 416) return error(404);
    return new Response(request.method === 'HEAD' || media.status === 416 ? null : media.body, {
      status: media.status, headers: outgoing
    });
  } catch {
    return error(503);
  }
}

export const onRequestGet = preview;
export const onRequestHead = preview;

import {reserve,release,StorageError} from '../_shared/storage.js';
import {isMedia,keyFor,mime,newAsset,validFile} from '../_shared/media.js';
import {serve} from './background.js';

const noStore={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const reply=(status,error)=>Response.json({error},{status,headers:noStore});

export async function rpc(env,token,name,args) {
  const headers={apikey:env.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'};
  if(token) headers.Authorization=token;
  const response=await fetch(new URL('/rest/v1/rpc/'+name,env.SUPABASE_URL),{
    method:'POST',body:JSON.stringify(args),headers,redirect:'manual',signal:AbortSignal.timeout(10000)
  });
  if ([401,403].includes(response.status)) throw new StorageError(403,'Access denied.');
  if (!response.ok) throw new StorageError(503,'Could not verify file access.');
  return response.json();
}

export async function removeMedia(env,token,asset) {
  if(!isMedia(asset)||!env.MEDIA_WRITER) throw new StorageError(409,'File unavailable.');
  const removed=await rpc(env,token,'vortex_media_write',{operation:'remove',asset,writer:env.MEDIA_WRITER});
  if(!removed) throw new StorageError(409,'File is still referenced or unavailable.');
  await env.MEMBER_BACKGROUNDS.delete(keyFor(asset));
}

async function upload(request,env,params,token) {
  const kind=params.get('kind');
  const type=request.headers.get('Content-Type');
  const ext=Object.keys(mime).find(k=>mime[k]===type);
  const size=Number(request.headers.get('Content-Length'));
  if (!['track','avatar','cover','photo'].includes(kind) || !ext || (kind==='track')!==(ext==='mp3') ||
      (kind==='cover' && ext!=='webp')) return reply(415,'Unsupported file format.');
  if (!Number.isSafeInteger(size) || size<4 || size>(kind==='track'?30000000:5000000) || !request.body)
    return reply(413,'Use MP3s up to 30 MB and images up to 5 MB.');
  const target=params.get('member');
  const owner=await rpc(env,token,'vortex_media_target',{target});
  if(!owner) return reply(403,'This account cannot upload here.');
  if(!await validFile(request,ext,size)) return reply(415,'The file content does not match the selected format.');
  const asset=newAsset(kind,owner,ext);
  const key=keyFor(asset), bucket=env.MEMBER_BACKGROUNDS;
  await reserve(bucket,key,size,owner,kind);
  try {
    const stream=new FixedLengthStream(size);
    const [,result]=await Promise.all([
      request.body.pipeTo(stream.writable),
      bucket.put(key,stream.readable,{httpMetadata:{contentType:type},customMetadata:{owner,kind,asset},
        onlyIf:{etagDoesNotMatch:'*'}})
    ]);
    if (!result) return reply(409,'Could not allocate file. Retry.');
    // Never return a path until its ownership has been recorded.
    const saved=await rpc(env,token,'vortex_media_write',{operation:'add',asset,writer:env.MEDIA_WRITER,category:kind,target:owner});
    if (!saved) {
      await bucket.delete(key);
      return reply(409,'Could not register the file.');
    }
    return Response.json({asset},{headers:noStore});
  } finally { await release(bucket,key).catch(()=>{}); }
}

export async function onRequest({request,env}) {
  const {method,headers}=request;
  const url=new URL(request.url);
  const asset=url.searchParams.get('asset');
  const token=headers.get('Authorization');
  const read=method==='GET'||method==='HEAD';
  if (!read && !['PUT','DELETE'].includes(method)) return reply(405,'Method not allowed.');
  if (!read && (headers.get('Origin')!==url.origin || !token?.startsWith('Bearer '))) return reply(403,'Sign in to upload.');
  if (!env.MEMBER_BACKGROUNDS || !env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY ||
      (!read && !env.MEDIA_WRITER)) return reply(503,'Media storage is unavailable.');
  try {
    if (env.MEDIA_OWNER_ONLY==='true' && (!token || await rpc(env,token,'dimension_is_owner',{})!==true))
      return reply(403,'Owner access required.');
    if (method==='PUT' && env.MEDIA_READ_ONLY==='true') return reply(503,'Uploads paused.');
    if (method==='PUT') return await upload(request,env,url.searchParams,token);
    if (!isMedia(asset)) return reply(404,'File not found.');
    if (method==='DELETE') {
      await removeMedia(env,token,asset);
      return new Response(null,{status:204,headers:noStore});
    }
    if (await rpc(env,token,'vortex_media_access',{asset})!==true) return reply(404,'File not found.');
    return await serve(request,env.MEMBER_BACKGROUNDS,keyFor(asset));
  } catch(error) {
    return error instanceof StorageError ? reply(error.status,error.message) : reply(503,'Storage unavailable. Retry shortly.');
  }
}

import {removeMedia} from './media.js';
import {keyFor} from '../_shared/media.js';
import {configure, inventory, mediaKey, StorageError} from '../_shared/storage.js';

function reply(data,status=200) {
  return Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}

export async function onRequest({request,env}) {
  const {method,headers} = request;
  if (!['GET','PUT','DELETE'].includes(method)) return reply({error:'Method not allowed.'},405);
  const token = headers.get('Authorization');
  if (!token?.startsWith('Bearer ')) return reply({error:'Sign in with the owner account.'},401);
  if (method!=='GET' && (headers.get('Origin')!==new URL(request.url).origin ||
      !headers.get('Content-Type')?.startsWith('application/json') || Number(headers.get('Content-Length')||Infinity)>32768))
    return reply({error:'Use the owner dashboard.'},403);
  const bucket = env.MEMBER_BACKGROUNDS;
  if (!bucket || !env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY)
    return reply({error:'Connect the R2 bucket and Supabase configuration.'},503);
  async function profiles() {
    const res=await fetch(new URL('/rest/v1/rpc/vortex_version_inventory',env.SUPABASE_URL),{
      method:'POST',body:'{}',redirect:'manual',signal:AbortSignal.timeout(8000),
      headers:{apikey:env.SUPABASE_PUBLISHABLE_KEY,Authorization:token,'Content-Type':'application/json'}
    });
    if ([401,403].includes(res.status)) throw new StorageError(res.status,'Owner access required.');
    if (!res.ok) throw new StorageError(503,'Cannot check profile references. Verify the inventory migration.');
    return res.json();
  }
  try {
    const data = await profiles();
    if (method!=='GET') {
      const body=await request.json().catch(()=>null);
      if (!body) return reply({error:'Invalid request.'},400);
      if (method==='PUT') await configure(bucket,body,data.members);
      else {
        const key=body.key;
        const record = data.media?.find(row=>keyFor(row.asset)===key);
        if (typeof key!=='string' || (!record && !mediaKey.test(key))) return reply({error:'Invalid file.'},400);
        const file=await bucket.head(key);
        if (!file || Date.now()-file.uploaded.getTime()<86400000 || file.uploaded.toISOString()!==body.uploaded)
          return reply({error:'File changed or too recent. Refresh the inventory.'},409);
        const fresh=await profiles();
        if (record) {
          await removeMedia(env,token,record.asset);
          return reply(await inventory(bucket,await profiles()));
        }
        if (fresh.snapshots.includes(key) || !fresh.members.some(m=>m.id===key.split('/')[0]) ||
            fresh.members.some(m=>m.draft===key || m.published===key))
          return reply({error:'Protected file. Refresh the inventory.'},409);
        await bucket.delete(key);
        return reply(await inventory(bucket,fresh));
      }
    }
    return reply(await inventory(bucket,data));
  } catch (e) {
    return e instanceof StorageError ? reply({error:e.message},e.status)
      : reply({error:'Storage request failed. Refresh to check the latest state.'},503);
  }
}

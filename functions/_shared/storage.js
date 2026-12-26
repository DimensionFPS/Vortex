import {isMedia,keyFor} from './media.js';

// A single conditional R2 object serializes reservations across Pages instances.
// The object lives outside the UUID namespace exposed by /api/background.
const stateKey = '_vortex/storage-v1.json';
const MB = 1000000;
const defaults = { budget:9500, allowance:300, overrides:{}, pending:{}, history:[] };
export const mediaKey = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(?:png|mp4|gif)$/;
export class StorageError extends Error {
  constructor(status,message) { super(message); this.status=status; }
}

async function read(bucket) {
  const object = await bucket.get(stateKey);
  const state = object ? await object.json() : structuredClone(defaults);
  if (!Number.isSafeInteger(state.budget) || !Number.isSafeInteger(state.allowance) ||
      !state.pending || !state.overrides || !Array.isArray(state.history)) throw Error('Bad storage state');
  for (const [key,item] of Object.entries(state.pending)) {
    if (item.expires < Date.now()) delete state.pending[key];
  }
  return {state,etag:object?.etag};
}

async function scan(bucket) {
  const files = [];
  let cursor;
  do {
    const result = await bucket.list({limit:1000,cursor,include:['customMetadata']});
    for (const object of result.objects) if (object.key !== stateKey) files.push(object);
    cursor = result.truncated ? result.cursor : undefined;
    if (result.truncated && !cursor) throw Error('Incomplete R2 inventory');
  } while (cursor);
  return files;
}

async function update(bucket,change) {
  for (let i=0;i<5;i++) {
    const {state,etag} = await read(bucket);
    await change(state);
    const onlyIf = etag ? {etagMatches:etag} : {etagDoesNotMatch:'*'};
    if (await bucket.put(stateKey,JSON.stringify(state),{onlyIf,httpMetadata:{contentType:'application/json'}})) return;
  }
  throw new StorageError(409,'Another upload is in progress. Retry in a moment.');
}

function usage(files,state) {
  const sizes = new Map(files.map(f=>[f.key,f.size]));
  for (const [key,item] of Object.entries(state.pending)) sizes.set(key,item.size);
  return sizes;
}

export async function reserve(bucket,key,size,owner=key.split('/')[0],kind='background') {
  await update(bucket,async state=>{
    const files=await scan(bucket);
    const index=new Map(files.map(f=>[f.key,f.customMetadata]));
    let total=0, personal=0, count=0;
    for (const [path,bytes] of usage(files,state)) {
      total+=bytes;
      const metadata=index.get(path)||state.pending[path];
      if ((metadata?.owner || path.split('/')[0])!==owner) continue;
      personal+=bytes;
      if ((metadata?.kind||'background')===kind) count++;
    }
    if (total+size > state.budget*MB) throw new StorageError(409,'R2 upload budget reached. Contact the owner.');
    if (personal+size > (state.overrides[owner] ?? state.allowance)*MB)
      throw new StorageError(409,'Storage limit reached. Contact the owner.');
    if (count>=({background:6,track:20,avatar:32,cover:32,photo:48})[kind])
      throw new StorageError(409,'File limit reached for this type. Review unused uploads.');
    state.pending[key]={size,owner,kind,expires:Date.now()+15*60*1000};
  });
}
export function release(bucket,key) {
  return update(bucket,state=>{delete state.pending[key];});
}

export async function configure(bucket,body,members) {
  const {budget,allowance,overrides} = body;
  const valid = n=>Number.isInteger(n) && n>=0 && n<=300;
  if (!Number.isInteger(budget) || budget<1 || budget>9500 || !valid(allowance) ||
      !overrides || typeof overrides!=='object' || Array.isArray(overrides) ||
      Object.entries(overrides).some(([id,n])=>!members.some(m=>m.id===id) || !valid(n)))
    throw new StorageError(400,'Use a budget of 1–9500 MB and member limits of 0–300 MB.');
  await update(bucket,state=>{
    if (body.revision !== (state.revision||0)) throw new StorageError(409,'Settings changed. Refresh and try again.');
    Object.assign(state,{budget,allowance,overrides,revision:(state.revision||0)+1});
  });
}

export async function inventory(bucket,{members,legacy,media=[],snapshots=[]}) {
  const retained = new Set(snapshots.filter(path=>isMedia(path)||mediaKey.test(path)).map(path=>isMedia(path)?keyFor(path):path));
  const [{state},objects] = await Promise.all([read(bucket),scan(bucket)]);
  const byId = new Map(members.map(m=>[m.id,m]));
  const drafts = new Set(members.map(m=>m.draft));
  const published = new Set(members.map(m=>m.published));
  const registered = new Map();
  for (const row of media) {
    if(!isMedia(row.asset)) continue;
    const key=keyFor(row.asset);
    registered.set(key,row);
    if(row.draft) drafts.add(key);
    if(row.published) published.add(key);
  }
  const hashes = new Map();
  const files = objects.map(object=>{
    const {key,size,uploaded,etag} = object;
    const row=registered.get(key);
    const member = byId.get(row?.member||key.split('/')[0]);
    const kind=row?.kind || (mediaKey.test(key)?'background':'unknown');
    const stateLabel = published.has(key) ? (drafts.has(key) ? 'Both' : 'Published')
      : drafts.has(key) ? 'Draft' : retained.has(key) ? 'Snapshot' : (!row && !mediaKey.test(key)) || !member ? 'Unverified'
      : state.pending[key] || Date.now()-new Date(uploaded).getTime()<86400000 ? 'Recent' : 'Unused';
    const file = {key,size,kind,uploaded,member:member?.id,username:member?.username,state:stateLabel};
    if (etag) {
      if (hashes.has(etag)) file.similar=hashes.get(etag).similar=true;
      else hashes.set(etag,file);
    }
    return file;
  });
  const bytes = files.reduce((n,f)=>n+f.size,0);
  const allocated = [...usage(objects,state).values()].reduce((a,b)=>a+b,0);
  const {budget,allowance,overrides,revision=0} = state;
  const paths = new Set(files.map(f=>f.key));
  const missing = [...new Set([...drafts,...published,...retained])].filter(path=>path && !paths.has(path)).length;
  return {bytes,allocated,missing,files,legacy,members:members.map(({id,username})=>({id,username})),
    settings:{budget,allowance,overrides,revision},checked:new Date().toISOString()};
}

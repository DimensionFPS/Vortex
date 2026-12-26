import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {inventory,configure,reserve,release} from '../functions/_shared/storage.js';
import {onRequest} from '../functions/api/storage.js';
const {PGlite}=createRequire(import.meta.url)('@electric-sql/pglite');
const uid='10000000-0000-4000-8000-000000000001';
const path=i=>uid+'/20000000-0000-4000-8000-00000000000'+i+'.mp4';
const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create schema auth;create schema dimension_private;create schema storage;
create function auth.uid() returns uuid language sql as $$select '${uid}'::uuid$$;
create function public.dimension_is_owner() returns boolean language sql as $$select current_setting('test.owner',true)='yes'$$;
create table dimension_private.member_profiles(owner_id uuid,username text,draft jsonb,published jsonb);
create table storage.objects(owner_id text,bucket_id text,metadata jsonb);
insert into dimension_private.member_profiles values('${uid}','solar','{"background":"${path(1)}","name":"private"}','{"background":"${path(2)}"}');
insert into storage.objects values('${uid}','dimension-tracks','{"size":5000}');`);
await db.exec(readFileSync('supabase/migrations/20261225234752_vortex_storage_inventory.sql','utf8'));
const read=async()=> (await db.query('select public.vortex_storage_inventory() as result')).rows[0].result;
await db.exec('set role anon');
await assert.rejects(read(),/permission denied/);
await db.exec('set role authenticated');
await assert.rejects(read(),/Owner access/);
await db.exec("set test.owner='yes'");
const data=await read();
assert.equal(data.legacy[0].bytes,5000);
assert.ok(!JSON.stringify(data).includes('private'));
await db.exec(`reset role; create table auth.users(id uuid primary key);insert into auth.users values('${uid}');
create function public.dimension_is_invited() returns boolean language sql as $$select auth.uid() is not null$$;
create or replace function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
set test.uid='${uid}';set test.owner='no';`);
await db.exec(readFileSync('supabase/migrations/20261225235830_r2_media.sql','utf8'));
await db.exec(`alter table storage.objects add column name text;
alter table dimension_private.member_profiles add primary key(owner_id);
create table dimension_private.profile_preview_links(owner_id uuid primary key,token_hash bytea,expires_at timestamptz);
create table dimension_private.social_connections(owner_id uuid,platform text,profile_url text);
create function dimension_private.locked_cosmetics(uuid) returns text[] language sql as $$select array[]::text[]$$;
create function dimension_private.effective_cosmetics(jsonb,text[]) returns jsonb language sql as 'select $1';
create function dimension_private.profile_badges(uuid) returns jsonb language sql as $$select '{}'::jsonb$$;
create function dimension_private.clean_profile_links(jsonb,integer) returns jsonb language sql as 'select $1';
create function dimension_private.clean_profile_controls(jsonb) returns jsonb language sql as $$select '{}'::jsonb$$;
create function dimension_private.check_cosmetic_access(jsonb,uuid) returns void language sql as 'select';`);
for(const [migration,signature] of [
  ['20261210234905_member_profile_extras','public.dimension_save_profile'],
  ['20261210234905_member_profile_extras','public.dimension_create_profile_preview'],
  ['20261210234905_member_profile_extras','public.dimension_read_profile_preview'],
  ['20261210234905_member_profile_extras','public.dimension_revoke_profile_preview'],
  ['20261207063455_member_cosmetic_access','public.dimension_owner_save_profile'],
  ['20261207222807_member_album_appearance','dimension_private.clean_music_album'],
  ['20261204223137_member_section_photos','dimension_private.clean_profile_sections'],
  ['20261204223137_member_section_photos','dimension_private.check_section_photo_paths']
]){
  const sql=readFileSync('supabase/migrations/'+migration+'.sql','utf8');
  const start=sql.indexOf('function '+signature+'(');
  assert.ok(start>=0,signature);
  await db.exec('create '+sql.slice(start,sql.indexOf('$$;',start)+3));
}
await db.exec(`create trigger dimension_check_section_photo_paths before insert or update of draft,published
  on dimension_private.member_profiles for each row execute function dimension_private.check_section_photo_paths()`);
await db.exec(readFileSync('supabase/migrations/20261226000100_r2_profile_checks.sql','utf8'));
await db.exec(`insert into dimension_private.vortex_media_writers values('fixture',sha256(convert_to('test','UTF8')),false)`);
await db.exec("create function public.dimension_my_profile() returns jsonb language sql as $$select jsonb_build_object('draft',draft) from dimension_private.member_profiles where owner_id=auth.uid()$$");
await db.exec(readFileSync('supabase/migrations/20261226100825_vortex_profile_snapshots.sql','utf8'));
await db.exec(`alter table storage.objects enable row level security;
grant usage on schema storage to authenticated;
grant select,delete on storage.objects to authenticated;
create policy read_fixture on storage.objects for select to authenticated using(true);
create policy delete_fixture on storage.objects for delete to authenticated using(true);`);
const uploaded=new Date(Date.now()-90000000);
let objects=[1,2,3].map(i=>({key:path(i),size:1000000,etag:String(i),uploaded}));
let version=0, state;
const bucket={
  async get(){const copy=state;return version?{etag:String(version),json:()=>JSON.parse(copy)}:null;},
  async put(key,body,{onlyIf}){
    if(version?onlyIf.etagMatches!==String(version):onlyIf.etagDoesNotMatch!=='*')return null;
    state=body;return {etag:String(++version)};
  },
  async list({cursor}){return cursor?{objects:objects.slice(1)}:{objects:objects.slice(0,1),truncated:true,cursor:'page2'};},
  async head(key){return objects.find(o=>o.key===key);},
  async delete(key){objects=objects.filter(o=>o.key!==key);}
};
data.snapshots=[];
const snap=await inventory(bucket,data);
assert.deepEqual(snap.files.map(f=>f.state),['Draft','Published','Unused']);
assert.equal(snap.bytes,3000000);
const env={MEMBER_BACKGROUNDS:bucket,SUPABASE_URL:'https://fixture.invalid',SUPABASE_PUBLISHABLE_KEY:'test'};
globalThis.fetch=async (url,options)=>options.headers.Authorization==='Bearer owner'?Response.json(data):new Response(null,{status:403});
const api=(method,token,body)=>{
  const headers={Origin:'https://test.invalid','Content-Type':'application/json'};
  if (token) headers.Authorization='Bearer '+token;
  if (body) headers['Content-Length']=String(JSON.stringify(body).length);
  return onRequest({env,request:new Request('https://test.invalid/api/storage',{method,headers,body:JSON.stringify(body)})});
};
assert.equal((await api('GET')).status,401);
assert.equal((await api('GET','member')).status,403);
assert.equal((await api('GET','owner')).status,200);
const limits={...snap.settings,budget:5,overrides:{[uid]:4}};
assert.equal((await api('PUT','member',limits)).status,403);
assert.equal((await api('PUT','owner',limits)).status,200);
await assert.rejects(configure(bucket,limits,data.members),/changed/);
const race=await Promise.allSettled([reserve(bucket,path(4),1000000),reserve(bucket,path(5),1000000)]);
assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
assert.equal((await inventory(bucket,data)).allocated,4000000);
await release(bucket,path(4));await release(bucket,path(5));
await assert.rejects(reserve(bucket,path(4),3000000),/budget/);
data.snapshots=[path(3)];
const {onRequest:background}=await import('../functions/api/background.js');
const deleteBackground=()=>background({env,request:new Request('https://test.invalid/api/background?'+new URLSearchParams({asset:path(3)}),{method:'DELETE',headers:{Authorization:'Bearer owner'}})});
const originalFetch=globalThis.fetch;
globalThis.fetch=async()=>Response.json(true);
assert.equal((await deleteBackground()).status,409);
globalThis.fetch=async()=>new Response(null,{status:503});
assert.equal((await deleteBackground()).status,503);
globalThis.fetch=originalFetch;
assert.equal((await api('DELETE','owner',{key:path(3),uploaded})).status,409);
data.snapshots=[];
for (const i of [1,2]) assert.equal((await api('DELETE','owner',{key:path(i),uploaded})).status,409);
assert.equal((await api('DELETE','member',{key:path(3),uploaded})).status,403);
assert.equal((await api('DELETE','owner',{key:path(3),uploaded})).status,200);
assert.equal(objects.length,2);
console.log('Storage SQL, permissions, pagination, quota races and cleanup passed');

const {onRequest:media}=await import('../functions/api/media.js');
globalThis.FixedLengthStream=class extends TransformStream { constructor(){super();} };
const files=new Map();
env.MEDIA_WRITER='test';
env.MEMBER_BACKGROUNDS={
  ...bucket,
  async put(key,body,opt){
    if(!key.startsWith('media/')) return bucket.put(key,body,opt);
    const bytes=new Uint8Array(await new Response(body).arrayBuffer());
    files.set(key,bytes);
    objects.push({key,uploaded,size:bytes.length,customMetadata:opt.customMetadata});
    return {key};
  },
  async get(key,opt){
    if(!key.startsWith('media/'))return bucket.get(key);
    const bytes=files.get(key),r=opt?.range;
    return {size:bytes.length,body:r?bytes.slice(r.offset,r.offset+r.length):bytes};
  }
};
globalThis.fetch=async(url,{headers,body})=>{
  const name=url.pathname.split('/').pop(),args=JSON.parse(body);
  await db.query("select set_config('test.uid',$1,false)",[headers.Authorization?uid:'']);
  const params=Object.keys(args).map((k,i)=>k+'=>$'+(i+1));
  const row=await db.query('select public.'+name+'('+params.join(',')+') result',Object.values(args));
  return Response.json(row.rows[0].result);
};
function call(method,params,body,type,auth=true,range){
  const headers={Origin:'https://test.invalid'};
  if(auth)headers.Authorization='Bearer test';
  if(range)headers.Range=range;
  if(body)Object.assign(headers,{'Content-Length':String(body.length),'Content-Type':type});
  return media({env,request:new Request('https://test.invalid/api/media?'+new URLSearchParams(params),{headers,method,body})});
}
assert.equal((await call('PUT',{kind:'avatar'},Buffer.from('junk'),'image/png')).status,415);
const assets={};
for(const [kind,type,bytes] of [
  ['photo','image/png',[137,80,78,71,13,10,26,10]],
  ['avatar','image/jpeg',[255,216,255,224]],
  ['cover','image/webp','RIFF0000WEBPVP8L'],
  ['track','audio/mpeg',[73,68,51,3,0,0,0,0,0,0,255,251,144,0]]
]){
  const response=await call('PUT',{kind},Buffer.from(bytes),type);
  assert.equal(response.status,200);
  const {asset}=await response.json();
  assets[kind]=asset;
  assert.equal((await call('GET',{asset},null,null,false)).status,404);
  assert.equal((await call('HEAD',{asset})).status,200);
  const part=await call('GET',{asset},null,null,true,'bytes=0-2');
  assert.equal(part.status,206);
  assert.deepEqual(Buffer.from(await part.arrayBuffer()),Buffer.from(bytes).subarray(0,3));
}
const other='10000000-0000-4000-8000-000000000002';
const album={enabled:false,tracks:[{title:'Fixture',track:assets.track,cover:assets.cover}]};
await assert.rejects(db.query('select dimension_private.clean_music_album($1,$2,null)',[album,other]),/uploaded by this account/);
const legacyTrack=crypto.randomUUID()+'.mp3';
await db.query('update storage.objects set name=$1',[legacyTrack]);
const profile={name:'Solar',avatar:assets.avatar,musicAlbum:album,
  sections:[{title:'Photo',body:'',photo:{path:assets.photo,alt:'Test',x:50,y:50}}]};
const save=async action=>{
  await db.query("select set_config('test.uid',$1,false)",[uid]);
  return db.query("select public.dimension_save_profile('solar',$1,$2)",[profile,action]);
};
await assert.rejects(db.query('insert into dimension_private.member_profiles(owner_id,draft) values($1,$2)',
  [other,{avatar:assets.avatar}]),/selected profile/);
profile.track=legacyTrack;
await save('draft');
for(const asset of Object.values(assets)){
  assert.equal((await call('GET',{asset},null,null,false)).status,404);
  assert.equal((await call('DELETE',{asset})).status,409);
}
await save('publish');
assert.equal((await db.query("select published->>'track' track from dimension_private.member_profiles")).rows[0].track,legacyTrack);
const publicRead=asset=>call('GET',{asset},null,null,false);
assert.equal((await publicRead(assets.track)).status,404);
profile.musicAlbum.enabled=true;
await save('publish');
for(const asset of Object.values(assets)){
  assert.equal((await publicRead(asset)).status,200);
  assert.equal((await call('DELETE',{asset})).status,409);
}
await db.query("select set_config('test.uid',$1,false)",[uid]);
const versions=async(action='list',title=null,id=null,expected=null)=>
  (await db.query('select public.vortex_snapshots($1,$2,$3,$4) as items',[action,title,id,expected])).rows[0].items;
await db.exec('set role anon');
await assert.rejects(versions(),/permission denied/);
await db.exec('set role authenticated');
await assert.rejects(versions('save','  '),/Choose a name/);
const [snapshot]=await versions('save','Night');
assert.equal(snapshot.title,'Night');
assert.equal(snapshot.profile,undefined);
await assert.rejects(versions('save','Night'),/different snapshot/);
await db.exec('reset role');
await db.query("insert into dimension_private.member_profiles(owner_id,username,draft) values($1,'other','{}')",[other]);
await db.query("select set_config('test.uid',$1,false)",[other]);
assert.deepEqual(await versions(),[]);
await assert.rejects(versions('restore',null,snapshot.id,{}),/unavailable/);
await assert.rejects(versions('remove',null,snapshot.id),/unavailable/);
await assert.rejects(versions('save','Unpublished'),/Publish a profile/);
await db.query("select set_config('test.uid',$1,false)",[uid]);
await db.query("update dimension_private.member_profiles set draft='{}',published='{\"name\":\"Now\"}' where owner_id=$1",[uid]);
const createPreview=async()=> (await db.query("select dimension_create_profile_preview()->>'token' token")).rows[0].token;
const preview=async token=> (await db.query("select dimension_read_profile_preview('solar',$1) is not null allowed",[token])).rows[0].allowed;
await assert.rejects(createPreview(),/Enable private preview/);
const shared={extras:{privatePreview:true}};
await db.query('update dimension_private.member_profiles set draft=$1 where owner_id=$2',[shared,uid]);
const first=await createPreview();
assert.equal(await preview(first),true);
const second=await createPreview();
assert.equal(await preview(first),false);
await db.exec("update dimension_private.profile_preview_links set expires_at=now()-interval '1 minute'");
assert.equal(await preview(second),false);
const revoked=await createPreview();
await db.exec('select dimension_revoke_profile_preview()');
assert.equal(await preview(revoked),false);
const beforeRestore=await createPreview();
assert.equal(await preview(beforeRestore),true);
await assert.rejects(versions('restore',null,snapshot.id,{name:'stale'}),/draft changed/);
for(const asset of Object.values(assets)){
  assert.equal((await publicRead(asset)).status,404);
  assert.equal((await call('DELETE',{asset})).status,409);
}
assert.equal((await db.query('select public.vortex_snapshot_uses($1) held',[legacyTrack])).rows[0].held,true);
await db.exec('set role authenticated');
assert.equal((await db.query('delete from storage.objects returning name')).rows.length,0);
await db.exec("reset role;set test.owner='yes'");
const report=(await db.query('select public.vortex_version_inventory() result')).rows[0].result;
const retained=(await inventory(env.MEMBER_BACKGROUNDS,report)).files.filter(f=>f.state==='Snapshot');
assert.equal(retained.length,5);
assert.ok(retained.some(f=>f.key===path(1)));
await db.exec("set test.owner='no'");
await versions('restore',null,snapshot.id,shared);
assert.equal(await preview(beforeRestore),false);
console.log('Private preview opt-in, replacement, expiry, revocation and restoration passed');
const restored=(await db.query('select draft,published from dimension_private.member_profiles where owner_id=$1',[uid])).rows[0];
assert.equal(restored.draft.avatar,assets.avatar);
assert.deepEqual(restored.published,{name:'Now'});
assert.equal((await db.query('select * from dimension_private.profile_preview_links')).rows.length,0);
assert.deepEqual(await versions('remove',null,snapshot.id),[]);
assert.equal((await call('DELETE',{asset:assets.avatar})).status,409);
console.log('Named snapshots, ownership, stale drafts, media retention and draft-only restoration passed');
await db.exec('update dimension_private.member_profiles set draft=null,published=null;set role authenticated');
assert.equal((await db.query('delete from storage.objects returning name')).rows.length,1);
await db.exec('reset role');
for(const asset of Object.values(assets))assert.equal((await call('DELETE',{asset})).status,204);
await assert.rejects(db.query('update dimension_private.member_profiles set draft=$1',[profile]),/Upload/);
await db.close();
console.log('All four uploads, mixed storage, draft and publish checks, private access, range reads and removal passed');

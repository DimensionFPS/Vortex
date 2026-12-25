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
await db.close();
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
for (const i of [1,2]) assert.equal((await api('DELETE','owner',{key:path(i),uploaded})).status,409);
assert.equal((await api('DELETE','member',{key:path(3),uploaded})).status,403);
assert.equal((await api('DELETE','owner',{key:path(3),uploaded})).status,200);
assert.equal(objects.length,2);
console.log('Storage SQL, permissions, pagination, quota races and cleanup passed');

import assert from 'node:assert/strict';
import {onRequestPost} from '../functions/api/member-credentials.js';

const env = {SUPABASE_URL:'https://project.invalid',SUPABASE_SERVER_KEY:'sb_secret_fixture',
  SUPABASE_PUBLISHABLE_KEY:'fixture',TURNSTILE_SITE_KEY:'site',TURNSTILE_SECRET_KEY:'private'};
const origin = 'https://preview.invalid';
const calls = [];
let limited = false;
globalThis.fetch = async (url,options) => {
  const path = new URL(url).pathname;
  calls.push(path);
  if (path.endsWith('/admin/users')) {
    assert.equal(JSON.parse(options.body).user_metadata.vortex_invite_key,'proof');
    return Response.json({});
  }
  assert.equal(options.headers.apikey,env.SUPABASE_SERVER_KEY);
  assert.equal(path,'/rest/v1/rpc/vortex_prepare_invited_signup');
  assert.match(JSON.parse(options.body).source_key,/^[0-9a-f]{64}$/);
  return Response.json(limited ? {limited:true} : {proof:'proof'});
};
async function signup(extra={},from=origin) {
  const request = new Request(origin+'/api/member-credentials',{method:'POST',
    headers:{Origin:from,'Content-Type':'application/json'},
    body:JSON.stringify({action:'signup',username:'solar',password:'test-password',...extra})});
  return (await onRequestPost({request,env})).status;
}
const inviteKey='00000000-0000-0000-0000-000000000001';
assert.equal(await signup(),400);
env.VORTEX_PUBLIC_SIGNUP='true'; // Old configuration must never enable public signups.
assert.equal(await signup({challenge:'test'}),400);
assert.equal(await signup({inviteKey},'https://elsewhere.invalid'),403);
assert.equal(calls.length,0);
assert.equal(await signup({inviteKey}),200);
limited=true;
assert.equal(await signup({inviteKey}),429);
assert.equal(calls.filter(path=>path.endsWith('/admin/users')).length,1);
console.log('Invite-only registration checks passed');

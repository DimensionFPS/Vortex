import assert from 'node:assert/strict';
import {onRequestPost,onRequestGet} from '../functions/api/member-credentials.js';

const env = {SUPABASE_URL:'https://project.invalid',SUPABASE_SERVER_KEY:'sb_secret_fixture',
  SUPABASE_PUBLISHABLE_KEY:'fixture',TURNSTILE_SITE_KEY:'site',TURNSTILE_SECRET_KEY:'private'};
const origin = 'https://preview.invalid';
const calls = [];
let valid = true;
globalThis.fetch = async (url,options) => {
  const path = new URL(url).pathname;
  calls.push(path);
  if (path.endsWith('siteverify')) return Response.json({success:valid,hostname:'preview.invalid',action:'signup'});
  if (path.endsWith('/admin/users')) {
    assert.equal(JSON.parse(options.body).user_metadata.vortex_invite_key,'proof');
    return Response.json({});
  }
  assert.equal(options.headers.apikey,env.SUPABASE_SERVER_KEY);
  return Response.json('proof');
};
async function signup(extra={},from=origin) {
  const request = new Request(origin+'/api/member-credentials',{method:'POST',
    headers:{Origin:from,'Content-Type':'application/json'},
    body:JSON.stringify({action:'signup',username:'solar',password:'test-password',...extra})});
  return (await onRequestPost({request,env})).status;
}
assert.deepEqual(await onRequestGet({env}).json(),{siteKey:null});
assert.equal(await signup({challenge:'test'}),400);
assert.equal(calls.length,0);
assert.equal(await signup({inviteKey:'00000000-0000-0000-0000-000000000001'}),200);
assert.equal(calls[0],'/rest/v1/rpc/dimension_prepare_password_signup');
env.VORTEX_PUBLIC_SIGNUP='true';
assert.deepEqual(await onRequestGet({env}).json(),{siteKey:'site'});
assert.equal(await signup(),400);
assert.equal(await signup({challenge:'test'},'https://elsewhere.invalid'),403);
valid=false;
assert.equal(await signup({challenge:'test'}),403);
assert.equal(calls.length,3);
valid=true;
assert.equal(await signup({challenge:'test'}),200);
assert.equal(calls.at(-2),'/rest/v1/rpc/vortex_public_signup');
delete env.TURNSTILE_SECRET_KEY;
assert.equal(await signup({challenge:'test'}),400);
console.log('Registration endpoint passed with mock providers');

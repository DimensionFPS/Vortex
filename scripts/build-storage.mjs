// Dedicated Pages project. No editor, member API, production secrets or sign-up route.
import {mkdir,copyFile,writeFile} from 'node:fs/promises';
const {SUPABASE_URL:url,SUPABASE_PUBLISHABLE_KEY:publishableKey}=process.env;
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url||'') || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey||'')) throw Error('Missing public Supabase configuration.');
await mkdir('storage-dist',{recursive:true});
for(const name of ['storage.css','storage-manager.js']) await copyFile('members/'+name,'storage-dist/'+name);
await copyFile('scripts/storage-login.js','storage-dist/login.js');
await copyFile('scripts/storage.html','storage-dist/index.html');
await writeFile('storage-dist/config.js','window.storageConfig='+JSON.stringify({url,publishableKey})+';');
await writeFile('storage-dist/_routes.json',JSON.stringify({version:1,include:['/api/storage'],exclude:[]}));
await writeFile('storage-dist/_headers',`/*
  Cache-Control: no-store
  X-Robots-Tag: noindex, nofollow
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
  Content-Security-Policy: default-src 'self'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; connect-src 'self' ${url}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'
`);

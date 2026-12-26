(() => {
  // Vortex R2 uses UUIDv8. Existing Supabase filenames remain UUIDv4.
  const managed = path => typeof path === 'string' && /(?:^|\/)[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[a-f0-9]{4}-[a-f0-9]{12}\.(?:mp3|jpg|gif|webp|png)$/.test(path);
  const url = asset => '/api/media?' + new URLSearchParams({asset});
  async function authorization(client) {
    const {data,error} = await client.auth.getSession();
    if (error || !data?.session) throw Error('Sign in again to manage files.');
    return 'Bearer '+data.session.access_token;
  }
  async function upload(client,kind,file,progress,member) {
    const token=await authorization(client);
    const params = new URLSearchParams({kind});
    if(member) params.set('member',member);
    return new Promise((resolve,reject)=>{
      const req=new XMLHttpRequest();
      req.open('PUT','/api/media?'+params);
      req.timeout=240000;
      req.responseType='json';
      req.setRequestHeader('Authorization',token);
      req.setRequestHeader('Content-Type',kind==='track'?'audio/mpeg':file.type);
      req.upload.onprogress=e=>{if(e.lengthComputable)progress?.(Math.round(e.loaded/e.total*100));};
      const fail=()=>reject(Error(req.response?.error || 'Upload interrupted. Retry to upload the file again.'));
      req.onload=()=>req.status===200 && managed(req.response?.asset) ? resolve(req.response.asset) : fail();
      req.onerror=req.ontimeout=req.onabort=fail;
      req.send(file);
    });
  }
  async function download(client,bucket,path) {
    if(!managed(path)) return client.storage.from(bucket).download(path);
    const res=await fetch(url(path),{headers:{Authorization:await authorization(client)},cache:'no-store'});
    if(!res.ok) throw Error('Media unavailable.');
    return {data:await res.blob()};
  }
  async function discard(client,paths) {
    // Existing Supabase objects are never deleted during a storage transition.
    const assets=[...new Set(paths.filter(managed))];
    if(!assets.length) return;
    const token=await authorization(client);
    for(const asset of assets) await fetch(url(asset),{method:'DELETE',headers:{Authorization:token}});
  }
  window.vortexMedia={managed,url,upload,download,discard};
})();

(() => {
  // Vortex R2 uses UUIDv8. Existing Supabase filenames remain UUIDv4.
  const managed = path => typeof path === 'string' && /(?:^|\/)[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[a-f0-9]{4}-[a-f0-9]{12}\.(?:mp3|jpg|gif|webp|png)$/.test(path);
  const url = asset => '/api/media?' + new URLSearchParams({asset});
  async function authorization(client) {
    const {data,error} = await client.auth.getSession();
    if (error || !data?.session) throw Error('Sign in again to manage files.');
    return 'Bearer '+data.session.access_token;
  }
  async function optimizeImage(file, kind) {
    const maxEdge = {avatar:1024, photo:1920, background:2560}[kind];
    if (!maxEdge || file.size < 300000 || !['image/jpeg','image/png','image/webp'].includes(file.type) ||
        !document.getElementById('optimize-photo')?.checked) return file;
    let image;
    try {
      // Canvas only keeps one frame. Skip animations and unknown headers.
      const bytes = new Uint8Array(await file.slice(0,65536).arrayBuffer());
      if (file.type === 'image/jpeg') {
        if (bytes[0] !== 255 || bytes[1] !== 216) return file;
      } else if (file.type === 'image/png') {
        const header = new TextDecoder('latin1').decode(bytes);
        if (bytes[0] !== 137 || !header.includes('IDAT') || header.includes('acTL')) return file;
      } else {
        const header = new TextDecoder('latin1').decode(bytes.subarray(8,16));
        if (!/^WEBPVP8[ XL]$/.test(header) || (header.endsWith('X') && (bytes[20] & 2))) return file;
      }
      image = await createImageBitmap(file);
      const scale = Math.min(1,maxEdge/Math.max(image.width,image.height));
      const output = document.createElement('canvas');
      output.width = Math.max(1,Math.round(image.width*scale));
      output.height = Math.max(1,Math.round(image.height*scale));
      output.getContext('2d').drawImage(image,0,0,output.width,output.height);
      const type = kind === 'background' || file.type === 'image/jpeg' ? file.type : 'image/webp';
      const blob = await new Promise(resolve => output.toBlob(resolve,type,.88));
      return blob?.type === type && blob.size && blob.size < file.size ? blob : file;
    } catch { return file; }
    finally { image?.close(); }
  }
  async function upload(client,kind,file,progress,member) {
    file = await optimizeImage(file,kind);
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
  window.vortexMedia={managed,url,optimizeImage,upload,download,discard};
})();

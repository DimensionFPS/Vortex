(() => {
  const get=id=>document.getElementById(id);
  const login=get('login'), logout=get('logout'), root=get('storage-manager'), status=get('status');
  const submit=login.querySelector('button');
  if (!window.supabase || !window.storageConfig) { status.textContent='Connection failed. Reload to retry.'; return; }
  const {url,publishableKey}=window.storageConfig;
  const client=window.supabase.createClient(url,publishableKey,{auth:{detectSessionInUrl:false,persistSession:false}});
  logout.onclick=async ()=>{
    root.hidden=true;
    root.replaceChildren();
    await client.auth.signOut({scope:'local'}).catch(()=>{});
    location.reload();
  };
  login.onsubmit=async e=>{
    e.preventDefault();
    submit.disabled=true;
    status.textContent='Checking access…';
    try {
      const email=get('username').value.trim().toLowerCase()+'@vortex.invalid';
      const {error}=await client.auth.signInWithPassword({email,password:get('password').value});
      get('password').value='';
      if(error) throw Error('Check your Vortex username and password.');
      const owner=await client.rpc('dimension_is_owner');
      if (owner.error || owner.data!==true) {
        await client.auth.signOut({scope:'local'});
        throw Error('Owner access required.');
      }
      login.hidden=true;
      root.hidden=logout.hidden=false;
      await window.vortexStorage.mount(root,client);
    } catch(e) {status.textContent=e.message;}
    finally {submit.disabled=false;}
  };
  status.textContent='';
  submit.disabled=false;
})();

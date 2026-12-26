(() => {
  const MB = 1000000;
  const size = n => n>=1000*MB ? (n/1e9).toFixed(2)+' GB' : n>=MB ? (n/MB).toFixed(2)+' MB' : n>=1000 ? (n/1000).toFixed(1)+' KB' : n+' B';
  const sum = (rows,key='size') => rows.reduce((n,item)=>n+item[key],0);
  function el(tag,label='',cls='') {
    const node=document.createElement(tag);
    node.textContent=label;
    node.className=cls;
    return node;
  }
  function button(label,fn,cls='') {
    const b=el('button',label,cls);
    b.type='button';
    b.onclick=fn;
    return b;
  }
  function field(name,value,max,min=0) {
    const input=el('input');
    Object.assign(input,{type:'number',min,max,required:value!=='',value,step:1});
    input.setAttribute('aria-label',name);
    return input;
  }
  function mount(root,client) {
    root.classList.add('vault');
    const head=el('div','','vault-line');
    const status=el('p','Connecting…','vault-note');
    status.setAttribute('role','status');
    const content=el('div');
    const refresh=button('Refresh',()=>load());
    head.append(el('h2','Storage manager'),refresh);
    root.replaceChildren(head,status,content);

    async function load(method='GET',body) {
      if (refresh.disabled) return;
      refresh.disabled=true;
      content.inert=true;
      status.textContent='Checking storage…';
      try {
        const {data,error}=await client.auth.getSession();
        if (error || !data.session) throw Error('Sign in again to view storage.');
        const headers={Authorization:'Bearer '+data.session.access_token};
        if (body) headers['Content-Type']='application/json';
        const response=await fetch('/api/storage',{method,headers,body:JSON.stringify(body),
          cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)});
        if ([401,403].includes(response.status)) content.replaceChildren();
        const result=await response.json();
        if (!response.ok) throw Error(result.error||'Storage unavailable.');
        draw(result);
        status.textContent=(method==='PUT'?'Limits saved · ':method==='DELETE'?'File removed · ':'')+
          'Updated '+new Date(result.checked).toLocaleTimeString()+' · '+result.members.length+' profiles';
      } catch(e) {
        status.textContent=e.message+' Refresh to retry.';
      } finally { refresh.disabled=false; content.inert=false; }
    }
    function draw({bytes,allocated,missing,files,settings,legacy,members}) {
      const unused=files.filter(f=>f.state==='Unused');
      const percent=allocated/(settings.budget*MB)*100;
      const cards=el('div','','vault-cards');
      function card(label,value,caption) {
        const box=el('div','','vault-card');
        box.append(el('span',label),el('strong',value),el('small',caption));
        cards.append(box);
        return box;
      }
      const used=card('R2 media',size(bytes),size(settings.budget*MB)+' upload budget');
      const bar=el('progress');
      bar.max=100; bar.value=Math.min(100,percent);
      bar.setAttribute('aria-label','R2 budget used');
      used.append(bar);
      card('Supabase media',size(sum(legacy,'bytes')),sum(legacy,'files')+' files · separate storage');
      card('Ready for review',size(sum(unused)),unused.length+' unused R2 files');
      content.replaceChildren(cards);
      if (percent>=70) content.append(el('p',Math.floor(percent)+'% of R2 budget allocated. '+
        (percent>=100?'New uploads are blocked.':percent>=95?'Very little space remains.':percent>=85?'Review unused files soon.':'Keep an eye on usage.'),'vault-alert'));
      if (missing) content.append(el('p',missing+' referenced files missing from R2. Check the bucket binding.','vault-alert'));
      if (allocated>bytes) content.append(el('p',size(allocated-bytes)+' reserved by pending uploads.'));
      const tabs=el('div','','vault-tabs');
      const panel=el('div');
      content.append(tabs,panel);
      function tab(label,render) {
        const b=button(label,()=>{
          for (const item of tabs.children) item.setAttribute('aria-pressed',String(item===b));
          panel.replaceChildren();
          render();
        });
        tabs.append(b);
        return b;
      }
      const byUser=m=>files.filter(f=>f.member===m.id);
      const overview=tab('Members',()=>{
        const search=el('input');
        search.type='search';
        search.placeholder='Find a member';
        search.setAttribute('aria-label','Find a member');
        const list=el('div');
        panel.append(search,list);
        function render() {
          list.replaceChildren();
          for (const m of [...members].sort((a,b)=>sum(byUser(b))-sum(byUser(a)))) {
            if (!m.username.includes(search.value.toLowerCase().trim())) continue;
            const row=el('div','','vault-row');
            const owned=byUser(m);
            const cap=(settings.overrides[m.id]??settings.allowance)*MB;
            const label=el('strong','@'+m.username);
            const amount=el('span',size(sum(owned))+' / '+size(cap)+' R2');
            if (sum(owned)>=cap) amount.className='vault-alert';
            row.append(label,amount,el('span',size(sum(legacy.filter(l=>l.member===m.id),'bytes'))+' Supabase'));
            list.append(row);
          }
          if (!list.childElementCount) list.append(el('p','No matching profiles.'));
        }
        search.oninput=render;
        render();
        panel.append(el('h3','R2 by category'));
        for(const [kind,label] of Object.entries({background:'Backgrounds',track:'Music',avatar:'Avatars',cover:'Album covers',photo:'Section photos'})){
          const items=files.filter(f=>f.kind===kind);
          const line=el('div','','vault-line');
          line.append(el('span',label+' · '+items.length),el('strong',size(sum(items))));
          panel.append(line);
        }
        const categories={'dimension-tracks':'Music','dimension-avatars':'Avatars & covers','dimension-section-photos':'Section photos'};
        panel.append(el('h3','Supabase by category'));
        for (const [bucket,name] of Object.entries(categories)) {
          const row=el('div','','vault-line');
          row.append(el('span',name),el('strong',size(sum(legacy.filter(f=>f.bucket===bucket),'bytes'))));
          panel.append(row);
        }
        panel.append(el('p','Member totals follow the uploader for Supabase and the profile for R2. Unmatched files count toward provider totals.','vault-note'));
      });
      function showFiles(rows) {
        panel.append(el('p','Both means saved in a draft and published. Snapshot files are protected. Only unreferenced files older than 24 hours with a known owner can be removed.','vault-note'));
        if (!rows.length) panel.append(el('p','No files to review.'));
        for (const f of rows) {
          const row=el('div','','vault-row');
          const info=el('div');
          info.append(el('strong',(f.username?'@'+f.username:'Unassigned')+' · '+(f.kind||'background')),el('small',f.key.split('/').at(-1)));
          row.append(info,el('span',size(f.size)+' · '+new Date(f.uploaded).toLocaleDateString()),el('span',f.state+(f.similar?' · matching ETag':'')));
          if (f.state==='Unused') row.append(button('Delete',()=>{
            if (confirm('Permanently remove '+f.key+' ('+size(f.size)+')? This cannot be undone.')) load('DELETE',{key:f.key,uploaded:f.uploaded});
          },'vault-delete'));
          panel.append(row);
        }
      }
      tab('R2 files · '+files.length,()=>showFiles(files));
      tab('Cleanup · '+unused.length,()=>showFiles(unused));
      tab('Limits',()=>{
        const form=el('form');
        const budget=field('R2 budget',settings.budget,9500,1);
        const allowance=field('Default allowance',settings.allowance,300);
        const overrides=new Map();
        function setting(name,input) {
          const label=el('label',name,'vault-line');
          label.append(input);
          form.append(label);
        }
        setting('Bucket budget (MB)',budget);
        setting('All R2 media per member (MB)',allowance);
        form.append(el('p','Leave a member blank to use the default. Zero pauses new uploads. The limit covers all media together, with up to six backgrounds per profile. Lowering a limit never deletes files.','vault-note'));
        for (const m of members) {
          const input=field(m.username,settings.overrides[m.id]??'',300);
          input.placeholder='Default';
          overrides.set(m.id,input);
          setting('@'+m.username+' (MB)',input);
        }
        const save=el('button','Save limits','vault-save');
        save.type='submit';
        form.append(save);
        form.onsubmit=e=>{
          e.preventDefault();
          const changes={};
          for (const [id,input] of overrides) if (input.value!=='') changes[id]=input.valueAsNumber;
          load('PUT',{revision:settings.revision,budget:budget.valueAsNumber,allowance:allowance.valueAsNumber,overrides:changes});
        };
        panel.append(form,el('p','Limits apply to uploads through the updated Vortex code. This is a bucket snapshot, not your Cloudflare bill.','vault-note'));
      });
      overview.onclick();
    }
    return load();
  }
  window.vortexStorage={mount};
})();

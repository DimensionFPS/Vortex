const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const browser = process.env.BROWSER_BIN || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'vrtx-ui-'));
// Exercise the real sign-in bootstrap with an immediately available member session.
const fixture = () => {
  window.dimensionMembersConfig = {};
  window.supabase = {createClient: () => ({
    auth: {getSession:async () => ({data:{session:{user:{id:'fixture'}}}})},
    rpc:async name => ({data:({
      dimension_is_invited:true,
      dimension_is_owner:false,
      dimension_my_profile:{username:'echo',draft:{name:'Echo'}},
      dimension_my_locked_cosmetics:[],
      vortex_achievements:{items:[],pins:[],locked:[]},
      dimension_my_socials:{}
    })[name]})
  })};
};
const clientCode = async function(){
 const check=(x,label)=>{if(!x)throw Error(label)};
 const q=s=>document.querySelector(s);
 const item={id:'1',title:'First Light',icon:'heart',rarity:'Epic',effects:['nameEffect:rainbow'],earned:'2026-12-01',pinned:false};
 const result={items:[item],pins:[],locked:[]};
 try{
 const ids=Array.from(document.querySelectorAll('[id]'),e=>e.id);
 check(ids.length===new Set(ids).size,'duplicate '+ids.filter((e,i)=>ids.indexOf(e)!==i));
 if(location.pathname==='/solar'){
   check(!q('#member-profile').hidden,'profile visible '+q('#profile-status').textContent);
   check(q('#lite-mode').checked && q('#enter-profile').hidden,'lite mode');
   check(q('.profile-tools .vortex-community'),'profile actions');
   check(q('#lite-mode').getAttribute('role')==='switch','lite switch');
   const review = window.vortexCommunity.review('Report comment','Describe the issue.','Send report',true);
   const dialog=q('dialog.community-review');
   dialog.querySelector('textarea').value='  x ';
   dialog.querySelector('form').requestSubmit(dialog.querySelector('[value=ok]'));
   check(dialog.open && dialog.querySelector('[aria-invalid=true]'),'trimmed report validation');
   dialog.querySelector('[type=button]').click();
   check(!await review && !dialog.isConnected,'cancel review');
   const player = window.dimensionMusicPlayer.prepare(q('#member-profile'),{audioVisualizer:false});
   let plays=0;
   player.audio.play=async()=>{plays++};
   player.offerPlayback();
   await player.switchTrack(Promise.resolve('/fixture1.mp3'));
   check(plays===0,'lite autoplay');
   await player.play();
   await player.switchTrack(Promise.resolve('/fixture2.mp3'));
   check(plays===2,'manual play and track change');
   const next = window.dimensionMusicPlayer.prepare(q('#member-profile'),{audioVisualizer:false});
   next.audio.play=async()=>{plays++};
   next.offerPlayback();
   await next.switchTrack(Promise.resolve('/fixture3.mp3'),true);
   check(plays===3,'explicit album selection');
   const volume=q('.member-music input');
   const controls=volume.parentElement;
   const box=controls.getBoundingClientRect();
   check(getComputedStyle(controls).position==='fixed' && box.left<=24 && box.bottom>=innerHeight-24,'volume pinned');
   check(getComputedStyle(volume).visibility==='visible' && getComputedStyle(volume).opacity==='1','volume visible without hover');
   volume.value='0';
   volume.dispatchEvent(new Event('input'));
   q('.member-music button').click();
   check(Number(localStorage.getItem('vortex.volume'))>0,'restored volume persisted');
   player.enableRoom(null,[]);
   q('.music-expand').click();
   const room=q('.listening-room');
   check(room.open && room.querySelector('.member-music input') && plays===3,'room preserves playback');
   check(room.querySelector('.room-queue').hidden,'single-track controls');
   room.querySelector('.room-top button').click();
   check(!room.open,'dismiss room');
 }else if(location.pathname==='/sign-up/'){
   await new Promise(resolve=>setTimeout(resolve,150));
   check(q('#invite-key').required && !q('#invite-key').hidden && !q('#invite-form').hidden,'invite-only signup');
 }else if(q('input[name=theme]')){
 q('input[value=peach]').click();
 check(getComputedStyle(document.documentElement).getPropertyValue('--tone').trim()==='#ffa881','peach theme');
 }else if(q('#achievement-admin')){
 q('#owner-dashboard').hidden=false;
 const fake={bytes:5000,allocated:5000,missing:0,files:[{key:'fixture.mp4',size:5000,state:'Draft',uploaded:new Date(),member:'fixture'}],settings:{budget:9500,allowance:300,overrides:{}},legacy:[],members:[{username:'solar',id:'fixture'}],checked:new Date()};
 const original=window.fetch;
 window.fetch=async()=>Response.json(fake);
 await window.vortexStorage.mount(q('#storage-manager'),{auth:{getSession:async()=>({data:{session:{access_token:'test'}}})}});
 check(q('.vault-row strong')?.textContent==='@solar','R2 owner summary');
 q('.vault-tabs button:nth-child(2)').click();
 check(!q('.vault-delete')&&q('.vault-row').textContent.includes('Draft'),'protected draft');
 q('.vault-tabs button:last-child').click();
 check(q('.vault input[type=number]').value==='9500','R2 budget');
 check(q('.vault').scrollWidth<=q('.vault').clientWidth+1,'storage overflow');
 window.fetch=original;
 q('#owner-dashboard').hidden=true;
 let calls=[];
 window.vortexRewards.admin(async (name,{op,payload})=>{calls.push({op,payload});return {items:[item],effects:item.effects}});
 await new Promise(r=>setTimeout(r,10));
 q('#achievement-admin select').value='1';q('#achievement-admin select').dispatchEvent(new Event('change'));
 q('.reward-form').requestSubmit();
 await new Promise(r=>setTimeout(r,10));
 check(calls[1]?.payload.effects[0]==='nameEffect:rainbow','save '+JSON.stringify(calls));
 }else if(location.pathname.endsWith('/editor-demo.html')){
   check(!q('#editor').hidden && q('#display-name').value==='Solstice','demo appeared');
   q('.looks [data-look="sakura"]').click();
   check(q('#profile-preview').dataset.preset==='sakura','demo style');
   q('button[value="publish"]').click();
   check(q('#editor-status').textContent.includes('Demo only'),'demo publish blocked');
 }else if(location.search==='?startup'){
   await new Promise(r=>setTimeout(r,80));
   check(!q('#editor').hidden && q('#retry-member-access').hidden && q('#display-name').value==='Echo','signed-in startup: '+q('#status').textContent);
 }else{
 let savedCursor;
 const snapshots=[];
 const versions={published:{name:'Echo',sections:[{title:'Old'}]},draft:{name:'Echo',sections:[{title:'<b>New</b>'}]}};
 const client={storage:{from:()=>({})},rpc:async (name,params)=>{
   if(name==='vortex_snapshots'){
     if(params.action==='save')snapshots.push({id:'test',title:params.title,saved:new Date().toISOString()});
     if(params.action==='remove')snapshots.pop();
     if(params.action==='restore')throw Error('unexpected restore');
     return {data:snapshots};
   }
   if(name==='vortex_profile_changes')return {data:versions};
   if(name==='dimension_save_profile') {savedCursor=params.details.cursorSettings;return {data:{username:'echo',draft:params.details}};}
   if(params?.pin){item.pinned=true;result.pins=[item]};return {data:name==='vortex_achievements'?result:name==='dimension_my_socials'?{}:[]}}};
 q('.member-access').hidden=false;
 const open = async (who='alpha',color='#100a1c') => {
   await window.dimensionEditor.open(client,false,{data:{draft:{name:'Echo',entryBackground:color},published:true,username:'echo',badges:['supporter']}},who);
 };
 await open();
 await new Promise(r=>setTimeout(r,60));
 check(!q('#editor').hidden,'open '+q('#status').textContent);
 const panel=q('#save-snapshot').closest('details');
 panel.open=true;
 const promptBefore=window.prompt,confirmBefore=window.confirm;
 window.prompt=()=>'<b>Night</b>';
 q('#save-snapshot').click();
 await new Promise(r=>setTimeout(r,30));
 check(q('#snapshot-list strong')?.textContent==='<b>Night</b>' && !q('#snapshot-list b'),'snapshot safely named');
 window.confirm=()=>false;
 q('#snapshot-list button').click();
 check(!q('#profile-form').inert && !q('#snapshot-status').textContent.includes('Working'),'restore cancelled');
 window.confirm=()=>true;
 q('#snapshot-list button:last-child').click();
 await new Promise(r=>setTimeout(r,20));
 check(!q('#snapshot-list li') && !snapshots.length,'snapshot removed');
 window.prompt=promptBefore;window.confirm=confirmBefore;panel.open=false;
 const compare=q('#compare-profile');
 compare.closest('details').open=true;
 compare.click();
 await new Promise(r=>setTimeout(r,10));
 check(q('#comparison-status').textContent==='1 change' && q('#profile-diff').textContent.includes('Sections › 1 › title'),'compare nested fields');
 check(q('#profile-diff').textContent.includes('<b>New</b>') && !q('#profile-diff b'),'plain text comparison');
 versions.published=versions.draft;
 compare.click();
 await new Promise(r=>setTimeout(r,10));
 check(q('#comparison-status').textContent.includes('matches') && !q('#profile-diff li'),'matching profiles');
 versions.published=null;
 compare.click();
 await new Promise(r=>setTimeout(r,10));
 check(q('#comparison-status').textContent.includes('No published'),'unpublished comparison');
 compare.closest('details').open=false;
 const hiddenCursor=q('#hide-cursor');
 const preview=q('#profile-preview');
 const cursorHidden=()=>preview.classList.contains('hide-member-cursor');
 check(!cursorHidden()&&!hiddenCursor.checked,'default cursor visible');
 q('a[href="#cursor-settings-group"]').click();
 hiddenCursor.click();
 check(cursorHidden()&&!document.body.classList.contains('hide-member-cursor'),'hide only inside profile');
 q('#undo-edit').click();check(!cursorHidden(),'undo hide cursor');
 q('#redo-edit').click();check(cursorHidden(),'redo hide cursor');
 hiddenCursor.click();
 q('a[href="#profile-settings"]').click();
 const color=q('#entry-background');
 const change = v=>{ color.value=v; color.dispatchEvent(new Event('input',{bubbles:true})); };
 q('a[href="#entry-settings"]').click();
 color.click();
 check(q('.color-studio').open,'color picker open');
 check(q('.color-studio').scrollWidth<=q('.color-studio').clientWidth,'color picker width');
 q('.tone-palette button').click();
 check(color.value==='#ffffff','swatch applied');
 q('[data-cancel]').click();
 check(color.value==='#100a1c'&&!q('.color-studio').open,'cancel color');
 color.click();
 const code=q('.tone-code');
 code.value='#21ae85';code.dispatchEvent(new Event('input'));
 q('[data-done]').click();
 check(color.value==='#21ae85'&&!q('.color-studio').open,'apply hex');
 q('#reset-style').click();
 q('a[href="#profile-settings"]').click();
 change('#654321');change('#123456');
 q('#undo-edit').click();check(color.value==='#100a1c','undo continuous color');
 check(q('#dirty').hidden,'undo cleared unsaved indicator');
 q('#redo-edit').click();check(color.value==='#123456','redo');
 hiddenCursor.click();
 q('.style-history details').open=true;
 q('#changed-setting').value='entry-background';
 q('#reset-setting').click();
 check(color.value==='#100a1c' && hiddenCursor.checked,'restore only one setting');
 q('#undo-edit').click();
 check(color.value==='#123456' && hiddenCursor.checked,'undo one setting');
 q('#undo-edit').click();
 check(!hiddenCursor.checked && color.value==='#123456','independent history steps');
 q('.style-history details').open=false;
 q('#reset-style').click();check(color.value==='#100a1c' && q('#setting-reset').hidden,'reset');
 q('#undo-edit').click();check(color.value==='#123456','undo reset');
 window.dimensionEditor.close();
 await open('beta');check(q('#style-recovery').hidden,'account isolation');
 window.dimensionEditor.close();
 await open();check(!q('#style-recovery').hidden,'recovery offer');
 q('#restore-style').click();check(color.value==='#123456','restore');
 window.dimensionEditor.close();
 await open('alpha','#112233');check(q('#style-recovery').hidden && color.value==='#112233','newer draft wins');
 change('#445566');
 window.dispatchEvent(new Event('pagehide'));
 check(localStorage.getItem('vrtx:style:v1:alpha'),'local save');
 hiddenCursor.click();
 q('button[value="draft"]').click();
 await new Promise(r=>setTimeout(r,60));
 check(q('#editor-status').textContent.includes('Draft saved'),'save draft '+q('#editor-status').textContent);
 check(!localStorage.getItem('vrtx:style:v1:alpha') && q('#dirty').hidden,'saved backup cleared');
 check(savedCursor?.hidden===true,'cursor visibility in saved draft');
 q('#undo-edit').click();check(!cursorHidden(),'undo saved cursor');
 q('#undo-edit').click();check(color.value==='#112233'&&!q('#dirty').hidden,'undo after save');
 q('#redo-edit').click();q('#redo-edit').click();check(color.value==='#445566'&&q('#dirty').hidden,'redo saved');
 check(q('.looks [aria-pressed=true]').dataset.look==='none','initial style');
 q('.looks [data-look="after-dark"]').click();
 check(q('#profile-preview').dataset.preset==='after-dark','style preview');
 q('#undo-edit').click();
 check(q('.looks [aria-pressed=true]').dataset.look==='none','style history sync');
 q('#switch-preview').click();check(q('#profile-form').dataset.view==='preview-title','preview shortcut');
 q('#switch-preview').click();check(q('#profile-form').dataset.view==='profile-settings','return to editing');
 q('a[href="#appearance-settings"]').click();
 q('.editor-glow-settings').open=true;
 const glow=q('#glow-name-intensity');
 const fill=()=>parseFloat(glow.style.getPropertyValue('--amount'));
 check(q('#glow-name-color').getBoundingClientRect().right < glow.getBoundingClientRect().left,'glow control spacing');
 const initial=glow.valueAsNumber;
 for(const n of [0,55,100]){
   glow.value=n;
   glow.dispatchEvent(new Event('input',{bubbles:true}));
   check(Math.abs(fill()-n)<0.01,'range fill '+n);
   check(q('.editor-glow-value').textContent===(n?n+'%':'Off'),'glow value label');
   if(n) check(q('#profile-preview').style.getPropertyValue('--glow-name').includes(n+'%'),'live glow');
 }
 q('#undo-edit').click();
 check(Math.abs(fill()-initial)<0.01,'slider undo');
 const frame=q('#photo-frame-width');
 check(Math.abs(parseFloat(frame.style.getPropertyValue('--amount'))-100/7)<0.01,'nonzero minimum');
 for(let a of document.querySelectorAll('.editor-sidebar a[href^="#"]')){
   a.click();check(q('#profile-form').dataset.view===a.hash.slice(1),a.hash);
 }
 q('#find-setting').value='badge position';q('#find-setting').dispatchEvent(new Event('input'));q('#matches button').click();
 check(document.activeElement.id==='badge-position','badge focus '+document.activeElement.id);
 q('#add-custom-link').click();
 const custom=q('#custom-links input');
 const setLink=(input,value)=>{input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}))};
 setLink(custom,'http://example.com');
 check(custom.validity.customError && !custom.nextElementSibling.hidden,'HTTP warning');
 setLink(custom,'https://discord.com/users/username');
 check(!custom.validity.customError && custom.nextElementSibling.textContent.includes('numeric ID'),'Discord advice');
 setLink(custom,'https://example.com/ok');
 check(custom.validity.valid && custom.nextElementSibling.hidden,'URL corrected');
 q('#custom-links button').click();
 q('#featured-link-enabled').click();check(!q('#featured-link-fields').hidden,'featured link');
 const featured=q('#featured-link-url');
 setLink(featured,'https://user@example.com');
 check(featured.validity.customError && !featured.nextElementSibling.hidden,'featured warning');
 setLink(featured,'https://example.com');
 check(featured.validity.valid && featured.nextElementSibling.hidden,'featured corrected');
 q('#featured-link-enabled').click();
 q('#badge-showcase-enabled').click();check(!q('#badge-showcase-list').hidden,'showcase');
 q('#earned-pins button').click();await new Promise(r=>setTimeout(r,20));
 check(q('#profile-preview .member-badge--reward'),'pin');
 q('#pick-setting').click();q('#profile-preview .member-profile-name').click();
 check(q('#profile-form').dataset.view==='profile-settings','pick');
 q('#compact-preview').click();check(q('.compact'),'phone');
 q('#tablet-preview').click();check(q('.tablet')&&!q('.compact'),'tablet');
 q('#tablet-preview').click();check(!q('.tablet'),'desktop');
 const ink=q('#anilist-title-color'), initialInk=ink.value;
 ink.value=q('#anilist-title-background').value;
 ink.dispatchEvent(new Event('input',{bubbles:true}));
 check(q('#contrast-check .warning')?.textContent.includes('1.00:1') && q('#check-summary').textContent.includes('warning'),'contrast warning');
 ink.value=initialInk;
 ink.dispatchEvent(new Event('input',{bubbles:true}));
 check(!q('#contrast-check .warning'),'contrast recovery');
 const selection=new DataTransfer();
 selection.items.add(new File([new Uint8Array(5100000)],'sample.mp3',{type:'audio/mpeg'}));
 q('#track').files=selection.files;
 q('#track').dispatchEvent(new Event('change',{bubbles:true}));
 check(q('#media-meter').value===5 && q('#media-sizes').textContent.includes('5.10 MB') && q('#upload-weight').classList.contains('warning'),'new media meter');
 q('#track').value='';
 q('#track').dispatchEvent(new Event('change',{bubbles:true}));
 check(!q('#media-sizes').children.length && !q('#media-meter').value,'media reset');
 window.prompt=()=> 'test look';
 q('#look-save').click();
 check(q('#saved-looks button')?.textContent==='test look','save style');
 const beforeShuffle=color.value;
 q('#look-shuffle').click();
 q('#saved-looks button').click();
 check(color.value===beforeShuffle,'restore style');
 q('a[href="#section-settings"]').click();
 q('#profile-checks').open=true;
 q('#add-profile-section').click();
 const photo=q('#profile-sections input[type=file]');
 const image=new DataTransfer();
 image.items.add(new File([Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='),c=>c.charCodeAt(0))],'section.gif',{type:'image/gif'}));
 photo.files=image.files;
 photo.dispatchEvent(new Event('change',{bubbles:true}));
 check(!photo.files.length && q('#media-sizes').textContent.includes('section.gif'),'staged section size');
 check(q('#profile-checks').scrollWidth<=q('#profile-checks').clientWidth,'checks overflow');
 [...document.querySelectorAll('#profile-sections button')].find(b=>b.textContent==='Remove photo').click();
 check(!q('#media-sizes').children.length,'removed section size');
 // Keep Edge's virtual clock from expiring while the native image encoder runs.
 const hold=setInterval(()=>fetch('/encoding'),100);
 try {
 const pcm=new Uint8Array(44+44100);
 pcm.set(Uint8Array.from(atob('UklGRmhWAABXQVZFZm10IBAAAAABAAIARKwAABCxAgAEABAAZGF0YURWAAA='),c=>c.charCodeAt(0)));
 const header=new DataView(pcm.buffer);
 header.setUint32(4,pcm.length-8,true);
 header.setUint32(40,pcm.length-44,true);
 pcm.fill(48,44,444);
 const mp3=await window.dimensionMusicUpload.convert(new File([pcm],'click.wav',{type:'audio/wav'}));
 const decoded=await new OfflineAudioContext(2,1,44100).decodeAudioData(await mp3.arrayBuffer());
 check(mp3.name==='click.mp3' && decoded.numberOfChannels===2 && decoded.getChannelData(0).some(n=>Math.abs(n)>.01),'stereo MP3 conversion');
 const optimize=window.vortexMedia.optimizeImage;
 const source=document.createElement('canvas');
 source.width=3072;source.height=384;
 source.getContext('2d').fillRect(0,0,80,80);
 const png=await new Promise(resolve=>source.toBlob(resolve));
 const background=new DataTransfer();
 background.items.add(new File([png],'palette.png',{type:'image/png'}));
 q('#background').files=background.files;
 q('#background').dispatchEvent(new Event('change',{bubbles:true}));
 await q('#preview-background img').decode();
 q('a[href="#entry-settings"]').click();
 color.click();
 check(q('.background-swatches button')?.title==='Background · #000000','background palette');
 q('.background-swatches button').click();
 check(color.value==='#000000','use background color');
 q('[data-cancel]').click();
 const large=new File([png,new Uint8Array(300000)],'transparent.png',{type:'image/png'});
 const toggle=q('#optimize-photo');
 toggle.checked=false;
 check(await optimize(large,'photo')===large,'image optimization opt-out');
 toggle.checked=true;
 check(await optimize(png,'photo')===png,'small file preserved');
 for(const [kind,width] of [['avatar',1024],['photo',1920],['background',2560]]){
   const result=await optimize(large,kind);
   check(result.size<large.size && result.type===(kind==='background'?'image/png':'image/webp'),'compress '+kind);
   const bitmap=await createImageBitmap(result);
   check(bitmap.width===width && bitmap.height===width/8,'image ratio '+kind);
   const ctx=source.getContext('2d');
   ctx.clearRect(0,0,source.width,source.height);
   ctx.drawImage(bitmap,0,0);
   check(ctx.getImageData(1,1,1,1).data[3]===255 && ctx.getImageData(200,1,1,1).data[3]===0,'alpha '+kind);
   bitmap.close();
 }
 for(const type of ['image/gif','video/mp4','image/webp']){
   const file=new File([large],'unchanged',{type});
   check(await optimize(file,'avatar')===file,'preserve '+type);
 }
 } finally {clearInterval(hold)}
 }
 check(innerWidth>=document.documentElement.scrollWidth,'overflow '+document.documentElement.scrollWidth);
 }catch(e){window.err.push(e.stack)}
 document.body.setAttribute('data-verdict',JSON.stringify(window.err));
};
const server=http.createServer((req,res)=>{
 if(req.url==='/encoding')return setTimeout(()=>res.end(),60);
 let p=req.url.split('?')[0];if(!/^\/[\w.\/-]+$/.test(p)||p.includes('..'))return res.end();
 const signup=p==='/sign-up/', profile=p==='/solar';
 if(signup)p='/sign-up/index.html';
 if(profile)p='/members/profile.html';
 let f='dist'+p;
 if(!fs.existsSync(f)||!fs.statSync(f).isFile())return res.end();
 let s=fs.readFileSync(f,'utf8');
 if(p.endsWith('html')){
 if(req.url.endsWith('?startup')) s=s.replace('<script defer src="/members/config.js"></script>','').replace(/<script defer src="(\/members\/sign-in[^"]+)"><\/script>/,'<script>('+fixture.toString()+')()</script><script defer data-startup src="$1"></script>');
 if(signup) s=s.replace('<script defer src="/members/config.js"></script>','').replace(/<script defer src="(\/members\/sign-in[^"]+)"><\/script>/,'<script>window.dimensionMembersConfig={};window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}})}})}</script><script defer src="$1"></script>');
 if(profile) s=s.replace('</head>','<script>localStorage.setItem("vortex.lite","yes");window.dimensionPublicProfileData={username:"solar",config:{},profile:Promise.resolve({name:"Solar",showComments:false,openingAnimation:"kon"})}</script></head>');
 if(!signup&&!req.url.endsWith('?startup')) s=s.replace(/<script defer src="\/members\/sign-in[^"]+"><\/script>/,'');
 s=s.replace('<head>','<head><script>window.err=[];onerror=(msg,file,line)=>err.push(msg+" at "+file+":"+line);onunhandledrejection=e=>err.push(String(e.reason))</script>').replace(/<script[^>]*src="(?:https:|\/members\/admin\.)[^>]*><\/script>/g,'').replace('</body>','<script>addEventListener("load",'+clientCode.toString()+')</script></body>');
 }
 res.setHeader('Content-Type',p.endsWith('html')?'text/html; charset=utf-8':p.endsWith('js')?'text/javascript':'text/css');res.end(s);
});
server.listen(0,'127.0.0.1',async()=>{
 const demos = fs.existsSync('dist/members/editor-demo.html') ? [['members/editor-demo',1280],['members/editor-demo',390]] : [];
 for(const [page,width] of [...demos,['solar',390],['sign-up/',390],['startup',1280],['editor',1280],['admin',1280],['admin',390],['index',1280],['editor',390],['index',390]]){
 await new Promise(done=>cp.execFile(browser,['--disable-crash-reporter','--disable-breakpad','--headless','--disable-gpu','--no-first-run','--disable-background-networking','--user-data-dir='+path.join(temp,'profile'+width),'--window-size='+width+',890','--virtual-time-budget=2200','--dump-dom','http://127.0.0.1:'+server.address().port+'/'+(['solar','sign-up/'].includes(page)?page:page==='startup'?'editor.html?startup':page+'.html')],{windowsHide:true,timeout:16000,maxBuffer:4000000},(err,out,log)=>{
 const verdict=out.match(/data-verdict="([^"]*)"/)?.[1]?.slice(0,520)||log.slice(-320);
 if(err||verdict!=='[]') process.exitCode=1;
 console.log(page,width,err?.message||verdict);done()}));
 }server.close();
 fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});
});

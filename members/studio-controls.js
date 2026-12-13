(() => {
  const root = document.getElementById('editor');
  const find = selector => root.querySelector(selector);
  const ns = 'http://www.w3.org/2000/svg';
  const paths = {
    save:'M4 3h13l4 4v14H3V3z M8 3v6h8V3 M8 21v-8h8v8',
    send:'M4 12 21 3l-6 18-4-7-7-2z M11 14 21 3',
    open:'M13 4h7v7M20 4 9 15 M10 5H4v15h15v-6',
    search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
    undo:'M9 5 3 11l6 6M3 11h12a6 6 0 0 1 6 6v2',
    redo:'M15 5l6 6-6 6m6-6H9a6 6 0 0 0-6 6v2',
    reset:'M3 4v6h6M4 9a9 9 0 1 1 0 7',
    pick:'M4 4l16 8-7 2-3 7zM14 14l6 6',
    phone:'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2zM11 18h2',
    link:'M10 14l4-4M8 12l-3 3a3 3 0 0 0 4 5l4-4M16 12l3-3a3 3 0 0 0-4-5l-4 4',
    chart:'M5 20V10M12 20V4M19 20V14',
    check:'M4 12l5 5L20 6',
    logout:'M10 4H4v16h6m5-13 5 5-5 5m5-5H9'
  };
  function icon(name) {
    const svg = document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('class','tool-icon');
    const path = document.createElementNS(ns,'path');
    path.setAttribute('d',paths[name]);
    svg.append(path);
    return svg;
  }
  for (const [selector,name] of Object.entries({
    '[value="draft"]':'save','[value="publish"]':'send','#public-profile-link':'open',
    '#undo-edit':'undo','#redo-edit':'redo','#reset-style':'reset','#pick-setting':'pick',
    '#compact-preview':'phone','.studio-search':'search','#sign-out':'logout'
  })) {
    const element = document.querySelector(selector);
    if (!element) continue;
    if (name === 'undo' || name === 'redo') element.textContent = element.textContent.slice(2);
    if (name === 'phone' || name === 'pick') {
      element.title = name === 'phone' ? 'Phone width' : 'Pick an element to edit';
      element.setAttribute('aria-label',element.title);
    }
    element.prepend(icon(name));
  }
  // Derive track fill from native values, including non-zero minima and restored drafts.
  const rangeSelector = '.editor-group input[type=range]';
  function paintRange(input) {
    const min = Number(input.min || 0);
    const span = Number(input.max || 100) - min;
    const fraction = span > 0 ? (input.valueAsNumber - min) / span : 0;
    input.style.setProperty('--amount', Math.max(0,Math.min(1,fraction))*100 + '%');
  }
  function paintRanges() {
    root.querySelectorAll(rangeSelector).forEach(paintRange);
  }
  root.addEventListener('input',event=>{
    if (event.target.matches(rangeSelector)) paintRange(event.target);
  }, true);
  root.addEventListener('reset',()=>queueMicrotask(paintRanges));
  new MutationObserver(paintRanges).observe(root,{attributes:true,attributeFilter:['hidden']});
  const addedRanges = new MutationObserver(records=>{
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        if (node.matches('input[type=range]')) paintRange(node);
        node.querySelectorAll('input[type=range]').forEach(paintRange);
      }
    }
  });
  root.querySelectorAll('.editor-group').forEach(group=>addedRanges.observe(group,{childList:true,subtree:true}));
  paintRanges();

  const nav = find('.editor-sidebar nav');
  for (const [id,title] of [['profile','Identity'],['music','Content'],['layout','Experience'],['rewards','Library']]) {
    const label = document.createElement('span');
    label.className = 'nav-caption';
    label.textContent = title;
    nav.querySelector('a[href="#'+id+'-settings"]').before(label);
  }
  find('.studio-search').append(Object.assign(document.createElement('kbd'),{textContent:'/'}));
  document.addEventListener('keydown',event => {
    if (root.hidden || event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey ||
        event.target.closest('input,textarea,select,[contenteditable]')) return;
    event.preventDefault();
    find('#find-setting').focus();
  });

  // Keep the select as the single source of truth for history, recovery and saved profiles.
  const select = find('#profile-preset');
  const choices = document.createElement('div');
  choices.className = 'looks';
  choices.setAttribute('role','group');
  choices.setAttribute('aria-label','Profile preset');
  const colors = [['#35304f','#b4a8f9'],['#47535b','#ecf2f6'],['#421a78','#b585ff'],['#7a3559','#ffbdd7']];
  function artwork(index) {
    const [ground,ink] = colors[index];
    const svg = document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 144 94');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('preserveAspectRatio','xMidYMid slice');
    const draw = (tag,attrs) => {
      const node = document.createElementNS(ns,tag);
      for (const [key,v] of Object.entries(attrs)) node.setAttribute(key,v);
      svg.append(node);
    };
    draw('rect',{width:144,height:94,fill:ground});
    if (index === 0) {
      for(let i=0;i<23;i++) draw('ellipse',{cx:72,cy:47,rx:52,ry:20,transform:'rotate('+i*7+' 72 47)',fill:'none',stroke:ink,'stroke-width':.7,opacity:.6});
    } else if (index === 1) {
      draw('circle',{cx:90,cy:32,r:16,fill:ink});
      for(let i=0;i<4;i++) draw('path',{d:'M-10 '+(75+i*7)+' Q'+(44+i*19)+' '+(3+i*19)+' 160 '+(65-i*9)+'V100H-10Z',fill:['#afbbc2','#849299','#55646d','#273038'][i]});
    } else if (index === 2) {
      for(let i=1;i<29;i++) draw('circle',{cx:i*19%144,cy:i*i%59,r:i%3===0?1:.5,fill:'#eddeff'});
      draw('path',{d:'M85 14a19 19 0 1 0 14 29A21 21 0 0 1 85 14',fill:ink});
      for(let i=0;i<12;i++) draw('path',{d:'M-8 '+(44+i*4)+' Q46 '+(90+i*3)+' 91 '+(56+i*4)+'T168 '+(53+i*4),fill:'none',stroke:ink,opacity:.75,'stroke-width':.8});
    } else {
      draw('path',{d:'M-4 84Q60 52 68 5M34 58Q86 56 121 22',fill:'none',stroke:'#40162d','stroke-width':4});
      for(const [x,y,r] of [[24,62,10],[51,42,15],[68,13,8],[87,46,10],[116,24,13],[64,65,6],[130,67,5]]) {
        for(let i=0;i<5;i++) draw('ellipse',{cx:x,cy:y-r*.74,rx:r*.56,ry:r*.8,transform:'rotate('+i*72+' '+x+' '+y+')',fill:ink,opacity:.87});
        draw('circle',{cx:x,cy:y,r:r*.26,fill:'#fff2de'});
      }
    }
    return svg;
  }
  for(const [i,opt] of Array.from(select.options).entries()) {
    const button = document.createElement('button');
    button.type='button';
    button.dataset.look=opt.value;
    button.append(artwork(i),Object.assign(document.createElement('span'),{textContent:i?opt.textContent:'Custom'}),icon('check'));
    button.onclick=()=>{
      if (select.value === opt.value) return;
      select.value=opt.value;
      for(const type of ['input','change']) select.dispatchEvent(new Event(type,{bubbles:true}));
    };
    choices.append(button);
  }
  function sync() {
    for(const button of choices.children) button.setAttribute('aria-pressed',String(select.value===button.dataset.look));
  }
  select.after(choices);
  select.hidden=true;
  select.addEventListener('input',sync);
  find('#profile-form').addEventListener('reset',()=>queueMicrotask(sync));
  new MutationObserver(sync).observe(root,{attributes:true,attributeFilter:['hidden']});
  sync();
  find('#profile-extras h3').textContent='Profile style';
  find('[for="profile-preset"]').hidden=true;
  find('#profile-extras').querySelectorAll('summary').forEach((summary,i)=>summary.prepend(icon(i?'chart':'link')));
  const switcher = document.createElement('button');
  switcher.id='switch-preview';
  switcher.type='button';
  const form = find('#profile-form');
  let previous = 'profile-settings';
  function syncTab() {
    const viewing = form.dataset.view === 'preview-title';
    if (!viewing) previous = form.dataset.view;
    switcher.textContent = viewing ? 'Edit' : 'Preview';
  }
  switcher.onclick=()=>{
    const target = form.dataset.view === 'preview-title' ? previous : 'preview-title';
    nav.querySelector('a[href="#'+target+'"]').click();
    document.getElementById(target).scrollIntoView({block:'start'});
  };
  find('.studio-search').after(switcher);
  new MutationObserver(syncTab).observe(form,{attributes:true,attributeFilter:['data-view']});
  syncTab();
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  select.addEventListener('input',()=>{
    const header = find('#profile-preview .member-profile-header');
    if (!motion.matches && header?.animate) header.animate([{opacity:.6,translate:'0 4px'},{opacity:1,translate:'0 0'}],{duration:260,easing:'ease-out'});
  });
  root.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button || motion.matches || button.closest('.editor-preview-content,.editor-button-map') || !button.animate) return;
    button.animate([{scale:'.965'},{scale:'1.012',offset:.65},{scale:'1'}],{duration:220,easing:'ease-out'});
  });
  nav.addEventListener('click',event=>{
    const link=event.target.closest('a[href^="#"]');
    if (!link) return;
    if (nav.scrollWidth>nav.clientWidth) nav.scrollTo({left:link.offsetLeft-nav.clientWidth/2+link.offsetWidth/2,behavior:motion.matches?'instant':'smooth'});
  });
})();

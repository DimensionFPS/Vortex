(() => {
  const editor = document.getElementById('editor');
  if (!window.HTMLDialogElement || !HTMLDialogElement.prototype.showModal) return;
  const panel = document.createElement('dialog');
  panel.className = 'color-studio';
  panel.setAttribute('aria-labelledby','color-title');
  panel.innerHTML = `
    <header><strong id="color-title">Choose color</strong><button type="button" aria-label="Close color picker" data-close>×</button></header>
    <div class="tone-plane" tabindex="0" role="group" aria-label="Saturation and brightness. Use arrow keys to adjust."><i></i></div>
    <input class="tone-hue" type="range" min="0" max="359" aria-label="Hue">
    <div class="tone-row">
      <button type="button" class="tone-original" aria-label="Restore original color" title="Restore original color"></button>
      <label>Hex <input aria-label="Hex color" class="tone-code" maxlength="7" autocomplete="off" spellcheck="false"></label>
    </div>
    <div class="tone-palette" role="group" aria-label="Quick colors"></div>
    <footer><button type="button" data-cancel>Cancel</button><button type="button" data-done>Done</button></footer>`;
  document.body.append(panel);
  const get = s => panel.querySelector(s);
  const plane = get('.tone-plane');
  const hue = get('.tone-hue');
  const hex = get('.tone-code');
  const original = get('.tone-original');
  let target, start, h, s, v;
  function decode(code) {
    const [r,g,b] = code.slice(1).match(/../g).map(pair => parseInt(pair,16)/255);
    v = Math.max(r,g,b);
    const d = v-Math.min(r,g,b);
    s = v ? d/v : 0;
    if (d) h = (360 + 60*(v===r ? (g-b)/d : v===g ? 2+(b-r)/d : 4+(r-g)/d)) % 360;
  }
  function encode() {
    return '#' + [5,3,1].map(n => {
      const k = (n+h/60)%6;
      return Math.round(255*v*(1-s*Math.max(0,Math.min(k,4-k,1)))).toString(16).padStart(2,'0');
    }).join('');
  }
  function render(typing=false) {
    const code = encode();
    hue.value = Math.round(h)%360;
    plane.style.setProperty('--hue',h);
    plane.firstElementChild.style.left = s*100+'%';
    plane.firstElementChild.style.top = (1-v)*100+'%';
    plane.firstElementChild.style.background = code;
    plane.setAttribute('aria-description',Math.round(s*100)+'% saturation, '+Math.round(v*100)+'% brightness');
    panel.style.setProperty('--chosen',code);
    if (!typing) hex.value = code.toUpperCase();
    hex.removeAttribute('aria-invalid');
    if (target.value !== code) {
      target.value = code;
      target.dispatchEvent(new Event('input',{bubbles:true}));
    }
  }
  function choose(code) { decode(code); render(); }
  function finish(save) {
    if (!target) return;
    if (save && hex.hasAttribute('aria-invalid')) { hex.focus(); return; }
    if (!save) choose(start);
    const field = target;
    target = null;
    panel.close();
    if (field.value !== start) field.dispatchEvent(new Event('change',{bubbles:true}));
    field.focus({preventScroll:true});
  }
  function place() {
    const box = target.getBoundingClientRect();
    const {width,height} = panel.getBoundingClientRect();
    const top = box.bottom+8+height<=innerHeight-10 ? box.bottom+8 : box.top-height-8;
    panel.style.top = Math.max(10,Math.min(top,innerHeight-height-10))+'px';
    panel.style.left = Math.max(10,Math.min(box.left,innerWidth-width-10))+'px';
  }
  editor.addEventListener('click',event=>{
    const field = event.target;
    if (!field.matches('.editor-group input[type=color]:enabled')) return;
    event.preventDefault();
    target = field;
    h=260;
    start=field.value;
    original.style.background=start;
    get('#color-title').textContent=field.getAttribute('aria-label') || field.labels?.[0]?.firstChild?.textContent?.trim() || 'Choose color';
    choose(start);
    panel.showModal();
    place();
    plane.focus({preventScroll:true});
  });
  window.addEventListener('resize',()=>{ if (target) place(); });
  const clamp=x=>Math.min(1,Math.max(0,x));
  function drag(event) {
    const box=plane.getBoundingClientRect();
    s=clamp((event.clientX-box.left)/box.width);
    v=1-clamp((event.clientY-box.top)/box.height);
    render();
  }
  plane.onpointerdown=event=>{
    if (event.button!==0) return;
    plane.setPointerCapture(event.pointerId);
    drag(event);
  };
  plane.onpointermove=event=>{ if (plane.hasPointerCapture(event.pointerId)) drag(event); };
  plane.onkeydown=event=>{
    const step=event.shiftKey ? .1 : .01;
    const delta={ArrowUp:[0,step],ArrowDown:[0,-step],ArrowLeft:[-step,0],ArrowRight:[step,0]}[event.key];
    if (!delta) return;
    event.preventDefault();
    s=clamp(s+delta[0]);
    v=clamp(v+delta[1]);
    render();
  };
  hue.oninput=()=>{ h=hue.valueAsNumber; render(); };
  hex.oninput=()=>{
    if (!/^#?[0-9a-f]{6}$/i.test(hex.value)) { hex.setAttribute('aria-invalid','true'); return; }
    decode('#'+hex.value.replace('#',''));
    render(true);
  };
  hex.onfocus=()=>hex.select();
  hex.onkeydown=event=>{ if(event.key==='Enter') finish(true); };
  original.onclick=()=>choose(start);
  for(const code of ['#ffffff','#11111b','#aa86ff','#708bff','#4fd9ce','#ffc075','#ff7999','#f2a4f4']) {
    const swatch=document.createElement('button');
    swatch.type='button';
    swatch.title=code;
    swatch.setAttribute('aria-label','Use '+code);
    swatch.style.background=code;
    swatch.onclick=()=>choose(code);
    get('.tone-palette').append(swatch);
  }
  panel.oncancel=event=>{ event.preventDefault(); finish(false); };
  panel.onclick=event=>{ if(event.target===panel && !panel.matches(':hover')) finish(false); };
  get('[data-close]').onclick=get('[data-cancel]').onclick=()=>finish(false);
  get('[data-done]').onclick=()=>finish(true);
})();

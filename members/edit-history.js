(() => {
  // Only track reversible editor preferences. Files, private links, profile copy and account fields stay out of storage.
  const ids = [
    'profile-preset','entry-background','opening-animation','background-effect','name-effect',
    'name-particles','typing-speed','photo-frame-style','photo-frame-color','photo-frame-width',
    'profile-now-playing','audio-visualizer','visualizer-style','visualizer-sensitivity','visualizer-color',
    'album-color','album-opacity','album-blur','badge-position','show-profile-invite','show-profile-sections',
    'navigation-color','navigation-text-auto','navigation-text-color','audio-button-color',
    'audio-button-text-auto','audio-button-text-color','hide-cursor','cursor-trail','cursor-color','cursor-hotspot',
    'section-icon-color','anilist-color','anilist-opacity','anilist-blur','anilist-title-background','anilist-title-color'
  ];
  const byId = id => document.getElementById(id);
  const value = field => field.type === 'checkbox' ? field.checked : field.value;
  const canSet = (field, next) => {
    if (field.type === 'checkbox') return typeof next === 'boolean';
    if (typeof next !== 'string') return false;
    if (field.tagName === 'SELECT') return Array.from(field.options).some(o => !o.disabled && o.value === next);
    if (field.type === 'color') return /^#[0-9a-f]{6}$/i.test(next);
    if (field.type === 'range') return next !== '' && Number(next) >= Number(field.min || 0) && Number(next) <= Number(field.max || 100);
    return false;
  };

  function start(form, userId, report) {
    const controller = new AbortController();
    const listen = (node, event, fn) => node.addEventListener(event, fn, {signal:controller.signal});
    const fields = [...ids.map(byId), ...form.querySelectorAll('#glow-parts input')].filter(Boolean);
    const key = userId && 'vrtx:style:v1:' + userId;
    const snapshot = () => Object.fromEntries(fields.map(field => [field.id,value(field)]));
    let base = snapshot();
    let last = base;
    let replaying = false;
    let pending;
    let timer;
    let touched = false;
    let storageOK = Boolean(key);
    const undo = [];
    const redo = [];
    const back = byId('undo-edit');
    const forward = byId('redo-edit');
    const note = byId('style-note');
    const recovery = byId('style-recovery');
    const reset = byId('reset-style');
    const setting = byId('changed-setting');
    const individual = byId('setting-reset');
    const changes = (a,b) => fields.filter(field => a[field.id] !== b[field.id]);
    function status(message) {
      back.disabled = !undo.length;
      forward.disabled = !redo.length;
      const changed = changes(base,last);
      reset.disabled = !changed.length;
      const available = changed.filter(field => canSet(field,base[field.id]));
      individual.hidden = !available.length;
      const selected = setting.value;
      setting.replaceChildren(...available.map(field => {
        const name = field.id.replaceAll('-',' ');
        return new Option(name[0].toUpperCase()+name.slice(1),field.id,false,field.id===selected);
      }));
      report(!reset.disabled);
      note.textContent = message;
    }
    function flush() {
      clearTimeout(timer);
      if (pending || !touched) return;
      const changed = changes(base,last);
      if (storageOK) {
        try {
          if (!changed.length) localStorage.removeItem(key);
          else {
            const patch = changed.map(({id}) => [id,base[id],last[id]]);
            localStorage.setItem(key, JSON.stringify({time:Date.now(),patch}));
          }
        } catch { storageOK = false; }
      }
      touched = false;
      status(!changed.length ? 'Style matches draft' : storageOK ? 'Style saved on this device' : key ? 'Style recovery unavailable' : 'Demo style changed');
    }
    function queue() {
      touched = true;
      clearTimeout(timer);
      status(pending ? 'Choose restore or discard' : 'Style changed');
      timer = setTimeout(flush,450);
    }
    function record(event) {
      if (replaying || form.inert) return;
      const next = snapshot();
      const diff = changes(last,next);
      if (!diff.length) return;
      const id = event?.target?.id;
      const now = performance.now();
      const recent = undo.at(-1);
      // A continuous slider or color drag should be one undo step.
      if (id && recent?.id === id && now - recent.time < 600 && ['color','range'].includes(event.target.type)) {
        recent.time = now;
      } else {
        undo.push({data:last,id,time:now});
        if (undo.length > 60) undo.shift();
      }
      redo.length = 0;
      last = next;
      queue();
    }
    function apply(next) {
      replaying = true;
      try {
        for (const field of fields) {
          const goal = next[field.id];
          if (goal === value(field) || !canSet(field,goal)) continue;
          if (field.type === 'checkbox') field.checked = goal;
          else field.value = goal;
          field.dispatchEvent(new Event('input',{bubbles:true}));
          field.dispatchEvent(new Event('change',{bubbles:true}));
        }
      } finally { replaying = false; }
    }
    const library = byId('saved-looks');
    const message = byId('look-message');
    const libraryKey = key && key + ':looks';
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = '.json,application/json';
    function changeLook(data) {
      if (form.inert || controller.signal.aborted) return;
      if (!data || data.version !== 1 || !data.style || Array.isArray(data.style) ||
          typeof data.style !== 'object') throw Error('Select a Vortex style export.');
      const safe = fields.filter(field=>Object.hasOwn(data.style,field.id) && canSet(field,data.style[field.id]));
      if (!safe.length) throw Error('No compatible settings found.');
      apply(Object.fromEntries(safe.map(field=>[field.id,data.style[field.id]])));
      record();
      message.textContent = 'Applied compatible settings. Review before publishing.';
    }
    const currentLook = () => ({version:1,style:snapshot()});
    listen(byId('look-shuffle'),'click',()=>{
      const colors = fields.filter(f=>f.type==='color' && !f.disabled);
      changeLook({version:1,style:Object.fromEntries(colors.map(f=>[f.id,'#'+Math.floor(Math.random()*16777216).toString(16).padStart(6,'0')]))});
    });
    listen(byId('look-export'),'click',()=>{
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(currentLook(),null,2)],{type:'application/json'}));
      a.download = 'vortex-style.json';
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    });
    listen(byId('look-import'),'click',()=>file.click());
    listen(file,'change',async ()=>{
      const chosen = file.files[0];
      file.value = '';
      if (!chosen) return;
      try {
        if (chosen.size > 32768) throw Error('Choose a style file under 32 KB.');
        changeLook(JSON.parse(await chosen.text()));
      } catch (e) {
        if (!controller.signal.aborted) message.textContent = e instanceof SyntaxError ? 'Invalid JSON file.' : e.message;
      }
    });
    function readLooks() {
      const looks = JSON.parse(localStorage.getItem(libraryKey)||'[]');
      if (!Array.isArray(looks)) throw Error('Invalid library');
      return looks;
    }
    function renderLooks() {
      library.replaceChildren();
      if (!libraryKey) return;
      const looks = readLooks();
      for (const look of looks) {
        const row = document.createElement('div');
        const use = document.createElement('button');
        const remove = document.createElement('button');
        row.className = 'profile-extra-actions';
        use.type = remove.type = 'button';
        use.textContent = look.name;
        remove.textContent = 'Delete';
        use.onclick = () => {
          try { changeLook(look); } catch(e) { message.textContent = e.message; }
        };
        remove.onclick = () => {
          if (!confirm('Delete this saved look?')) return;
          try {
            localStorage.setItem(libraryKey,JSON.stringify(readLooks().filter(entry=>entry.id!==look.id)));
            renderLooks();
          } catch { message.textContent = 'Unable to update this library.'; }
        };
        row.append(use,remove);
        library.append(row);
      }
    }
    byId('look-save').disabled = !libraryKey;
    message.textContent = '';
    listen(byId('look-save'),'click',()=>{
      const name = prompt('Name this look')?.trim().slice(0,40);
      if (!name) return;
      try {
        const looks = readLooks();
        if (looks.length >= 12) { message.textContent = 'Delete a look first. This device stores 12.'; return; }
        looks.unshift({...currentLook(),name,id:crypto.randomUUID()});
        localStorage.setItem(libraryKey,JSON.stringify(looks));
        renderLooks();
        message.textContent = 'Saved on this device.';
      } catch { message.textContent = 'Unable to save on this device.'; }
    });
    try { renderLooks(); } catch { message.textContent = 'Saved looks unavailable.'; }
    function move(from,to) {
      if (!from.length || form.inert) return;
      to.push({data:last});
      apply(from.pop().data);
      last = snapshot();
      queue();
    }
    listen(back,'click',()=>move(undo,redo));
    listen(forward,'click',()=>move(redo,undo));
    listen(reset,'click',()=>{ apply(base); record(); });
    listen(byId('reset-setting'),'click',()=>{
      const id = setting.value;
      if (!id || form.inert) return;
      apply({...last,[id]:base[id]});
      record();
      (individual.hidden ? individual.parentElement.querySelector('summary') : setting).focus();
    });
    listen(form,'input',event=>{ if (fields.includes(event.target)) record(event); });
    listen(form,'click',event=>{
      if (event.target.closest('#reset-entry-color,#reset-navigation-color,#reset-audio-button-color')) record();
    });
    listen(document,'keydown',event=>{
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.defaultPrevented || form.inert) return;
      if (event.target.closest('textarea,[contenteditable],input:not([type=range]):not([type=checkbox]):not([type=color])')) return;
      const k = event.key.toLowerCase();
      if (k !== 'z' && k !== 'y') return;
      event.preventDefault();
      if (event.shiftKey || k === 'y') move(redo,undo);
      else move(undo,redo);
    });
    listen(window,'pagehide',flush);
    listen(document,'visibilitychange',()=>{ if (document.hidden) flush(); });
    function dismiss(restore) {
      const data = pending;
      pending = null;
      recovery.hidden = true;
      if (restore && data) {
        const safe = Object.fromEntries(Object.entries(data).filter(([id]) => last[id] === base[id]));
        apply({...last,...safe});
        record();
      }
      touched = true;
      flush();
    }
    listen(byId('restore-style'),'click',()=>dismiss(true));
    listen(byId('discard-style'),'click',()=>dismiss(false));
    status('Style history');
    recovery.hidden = true;
    if (key) {
      try {
        const backup = JSON.parse(localStorage.getItem(key));
        if (backup && Date.now()-backup.time < 7*86400000 && Array.isArray(backup.patch)) {
          const safe = {};
          for (const [id,old,next] of backup.patch) {
            const field = fields.find(f=>f.id === id);
            if (field && base[id] === old && canSet(field,next) && old !== next) safe[id] = next;
          }
          if (Object.keys(safe).length) {
            pending = safe;
            byId('restore-label').textContent = 'Recover unsaved style changes from ' + new Date(backup.time).toLocaleString() + '?';
            recovery.hidden = false;
          }
        }
        if (backup && !pending) localStorage.removeItem(key);
      } catch { storageOK = false; }
    }
    return {
      tracks(field) { return fields.includes(field); },
      saved() {
        if (undo.length) undo.at(-1).id = null;
        base = last = snapshot();
        pending = null;
        recovery.hidden = true;
        touched = true;
        flush();
      },
      close() {
        flush();
        controller.abort();
        recovery.hidden = true;
      }
    };
  }
  window.vortexHistory = { start };
})();

(() => {
  const metrics = { publish:'Published profile', links:'Custom links', songs:'Album tracks', socials:'Verified socials', manual:'Owner award' };
  const limits = { publish:1, links:8, songs:5, socials:100, manual:1 };
  const effectName = id => id.replace(/([a-z])([A-Z])/g, '$1 $2').replace('.', ' ').replace(':', ' / ');
  function el(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }
  function action(label, fn) {
    const b = el('button', label);
    b.type = 'button';
    b.onclick = fn;
    return b;
  }

  let revision = 0;
  let previous;
  function clear() {
    revision++;
    previous = null;
    document.querySelector('#rewards').replaceChildren();
    document.querySelector('#earned-pins').replaceChildren();
    document.querySelector('#reward-toast')?.remove();
  }
  async function member(client, update, args = {}) {
    const ticket = ++revision;
    const panel = document.querySelector('#rewards');
    const pins = document.querySelector('#earned-pins');
    const result = await Promise.resolve(client.rpc('vortex_achievements', args)).catch(() => ({}));
    if (ticket !== revision) return;
    if (!result.data || result.error) {
      const target = args.pin ? pins : panel;
      target.replaceChildren(el('p', args.pin ? 'Could not change your showcase. You can pin up to five badges.' : 'Achievements are unavailable.'),
        action('Refresh', () => member(client, update)));
      return;
    }
    const { items } = result.data;
    const earned = items.filter(item => item.earned);
    const fresh = earned.filter(item => previous && !previous.has(item.id));
    previous = new Set(earned.map(item => item.id));
    if (fresh.length) {
      document.querySelector('#reward-toast')?.remove();
      const toast = el('div', 'Unlocked · ' + fresh.map(item => item.title).join(', '));
      toast.id = 'reward-toast';
      toast.setAttribute('role','status');
      document.body.append(toast);
      setTimeout(() => toast.remove(), 5000);
    }
    panel.replaceChildren(el('h3', items.length ? earned.length + ' of ' + items.length + ' unlocked' : 'No achievements available yet'));
    pins.replaceChildren(el('h3','Achievement badges'), el('p', earned.length ?
      'Pin up to five badges. Changes appear immediately on your public profile.' : 'Unlocked badges will appear here.'));
    for (const item of items) {
      const row = document.createElement('section');
      row.className = 'milestone';
      panel.append(row);
      if (!item.title) { row.append(el('strong','Secret achievement')); continue; }
      row.dataset.rarity = item.rarity;
      row.append(el('small',item.rarity), el('strong',item.title), el('span',item.description));
      if (item.earned) {
        row.append(el('span', 'Unlocked ' + new Date(item.earned).toLocaleDateString()));
        const toggle = action((item.pinned ? 'Unpin ' : 'Pin ') + item.title, () => {
          pins.inert = true;
          member(client, update, {pin:item.id, show_pin:!item.pinned}).finally(() => { pins.inert = false; });
        });
        toggle.setAttribute('aria-pressed', String(item.pinned));
        pins.append(toggle);
      } else if (item.metric !== 'manual') {
        const bar = document.createElement('progress');
        bar.max = item.goal;
        bar.value = item.progress;
        bar.setAttribute('aria-label',item.title);
        row.append(el('span', metrics[item.metric] + ' · ' + item.progress + ' / ' + item.goal), bar);
      } else row.append(el('span','Awarded by the owner'));
      if (item.ends_at && !item.earned) row.append(el('small','Ends ' + new Date(item.ends_at).toLocaleString()));
      if (item.effects.length) row.append(el('small',item.effects.map(effectName).join(' · ')));
    }
    if (items.length) panel.append(el('p','Progress uses your published profile. Pin unlocked achievements in Badges.'));
    update(result.data);
  }

  function admin(rpc) {
    const root = document.querySelector('#achievement-admin');
    const note = el('p','Loading achievements…');
    note.setAttribute('role','status');
    const body = document.createElement('div');
    root.replaceChildren(el('h2','Achievements'),note,body);
    async function run(op, payload = {}) {
      body.inert = true;
      try {
        const data = await rpc('vortex_manage_achievements',{op,payload});
        if (op === 'recipients') {
          note.textContent = data.length ? data.map(name => '@' + name).join(', ') : 'No recipients yet.';
        } else {
          render(data);
          note.textContent = op === 'list' ? 'Choose a badge and any exclusive effects. Changes apply to future awards.' : 'Changes saved.';
        }
      } catch (err) {
        note.textContent = err.code === '22023' ? err.message : 'Could not complete that action. Check the achievement setup and username.';
      } finally { body.inert = false; }
    }
    function render({items,effects}) {
      body.replaceChildren();
      const select = document.createElement('select');
      select.setAttribute('aria-label','Edit achievement');
      select.add(new Option('New achievement',''));
      for (const item of items) select.add(new Option((item.retired ? 'Archived · ' : '') + item.title,item.id));
      const form = document.createElement('form');
      form.className = 'reward-form';
      body.append(select,form);
      function edit(item) {
        form.replaceChildren();
        function field(name, title, type, choices) {
          const label = el('label',title);
          const input = document.createElement(choices ? 'select' : 'input');
          if (choices) for (const [key,value] of Object.entries(choices)) input.add(new Option(value,key));
          else input.type = type;
          input.name = name;
          if (type === 'checkbox') input.checked = Boolean(item[name]);
          else if (item[name] != null) input.value = item[name];
          label.append(input);
          form.append(label);
          return input;
        }
        function choices(name, title, values) {
          return field(name,title,null,Object.fromEntries(values.map(v => [v,v])));
        }
        if (!item.retired) {
          const title = field('title','Badge name','text');
          title.required = true;
          title.maxLength = 48;
          field('description','Description','text').maxLength = 240;
          choices('icon','Icon',['star','diamond','heart','layers','play']);
          choices('rarity','Rarity',['Common','Uncommon','Rare','Epic','Legendary','Mythic']);
          const kind = field('metric','Requirement',null,metrics);
          const goal = field('goal','Target','number');
          goal.min = 1;
          goal.required = true;
          kind.onchange = () => {
            goal.max = limits[kind.value];
            goal.value = Math.min(Number(goal.value) || 1, limits[kind.value]);
          };
          kind.onchange();
          const end = field('ends_at','Ends at (local time, optional)','datetime-local');
          if (item.ends_at) {
            const date = new Date(item.ends_at);
            end.value = new Date(date - date.getTimezoneOffset()*60000).toISOString().slice(0,16);
          }
          const rewards = field('effects','Exclusive effects',null,Object.fromEntries(effects.map(id => [id,effectName(id)])));
          rewards.multiple = true;
          for (const option of rewards.options) option.selected = item.effects?.includes(option.value) || false;
          form.append(el('small','Select multiple with Ctrl or Command. To add options, mark effects exclusive below and refresh this page.'));
          field('secret','Hide until earned','checkbox');
          field('enabled','Enable achievement','checkbox');
          field('backfill','Include qualifying existing profiles','checkbox');
          const submit = el('button','Save achievement');
          submit.type = 'submit';
          form.append(submit);
          form.onsubmit = event => {
            event.preventDefault();
            const payload = Object.fromEntries(new FormData(form));
            payload.id = item.id || '';
            payload.effects = Array.from(rewards.selectedOptions,o => o.value);
            payload.ends_at = end.value ? new Date(end.value).toISOString() : '';
            for (const key of ['secret','enabled','backfill']) payload[key] = form.elements[key].checked;
            run('save',payload);
          };
        } else form.onsubmit = event => event.preventDefault();
        if (!item.id) return;
        const user = field('recipient','Member username','text');
        user.removeAttribute('name');
        const grant = op => {
          const username = user.value.trim().replace(/^@/,'');
          if (!username) { user.focus(); return; }
          run(op,{id:item.id,username});
        };
        form.append(action('Recipients',()=>run('recipients',{id:item.id})),
          action('Grant',()=>grant('grant')), action('Revoke',()=>grant('revoke')));
        if (!item.retired) form.append(action('Archive',()=>{
          if (confirm('Stop awarding this achievement? Existing rewards will be kept.')) run('retire',{id:item.id});
        }));
      }
      select.onchange = () => edit(items.find(i => i.id === select.value) || {});
      edit({});
    }
    run('list');
  }
  window.vortexRewards = { admin, member, clear };
})();

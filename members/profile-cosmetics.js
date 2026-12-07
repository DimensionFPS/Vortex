(() => {
  const groups = [
    ['openingAnimation', 'Opening animations', 'fade', [
      ['zoom', 'Zoom'], ['slide', 'Slide up'], ['slide-down', 'Slide down'], ['slide-left', 'Slide left'],
      ['curtain', 'Curtain'], ['iris', 'Iris'], ['kon', 'Kon - WIP']
    ]],
    ['backgroundEffect', 'Background effects', 'none', [
      ['rain', 'Rain'], ['snow', 'Snow'], ['storm', 'Thunderstorm'],
      ['fog', 'Fog'], ['fireflies', 'Fireflies'], ['stars', 'Stars']
    ]],
    ['nameEffect', 'Display name effects', 'none', [['rainbow', 'Rainbow'], ['typing', 'Typewriter']]],
    ['nameParticles', 'Name particles', 'none', [
      ['sparkles', 'Sparkles'], ['embers', 'Embers'], ['dots', 'Dots'], ['hearts', 'Hearts']
    ]],
    ['cursorSettings.trail', 'Cursor trails', 'none', [
      ['comet', 'Comet'], ['sparkles', 'Sparkles'], ['dots', 'Dots']
    ]],
    ['profileBorder.style', 'Profile picture frames', 'none', [
      ['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']
    ]],
    ['visualizerStyle', 'Audio visualizer styles', 'bars', [
      ['dots', 'Dots'], ['waveform', 'Waveform'], ['pulse', 'Pulse rings']
    ]]
  ];
  const byKey = new Map(groups.map(group => [group[0], group]));
  const all = groups.flatMap(([key, , , choices]) => choices.map(([value]) => key + ':' + value));

  function apply(input, key, locked) {
    const group = byKey.get(key);
    if (!group || !(input instanceof HTMLSelectElement)) return;
    for (const option of input.options) {
      option.dataset.cosmeticLabel ||= option.textContent;
      option.disabled = locked.has(key + ':' + option.value);
      option.textContent = option.dataset.cosmeticLabel + (option.disabled ? ' · Exclusive' : '');
    }
    if (input.selectedOptions[0]?.disabled) input.value = group[2];
  }

  function admin(panel, rpc) {
    const form = panel.querySelector('form');
    const fields = form.querySelector('fieldset');
    const select = form.elements.cosmetic;
    const username = form.elements.username;
    const changeRule = panel.querySelector('[data-cosmetic-rule]');
    const rule = panel.querySelector('[data-cosmetic-mode]');
    const status = panel.querySelector('[role="status"]');
    const list = panel.querySelector('ul');
    const [previous, next] = panel.querySelectorAll('nav button');
    let exclusive = false;
    let loaded = false;
    let cursors = [''];
    let last;

    for (const [key, label, , choices] of groups) {
      const group = document.createElement('optgroup');
      group.label = label;
      for (const [value, name] of choices) group.append(new Option(name, key + ':' + value));
      select.append(group);
    }

    async function load() {
      const access = await rpc('dimension_owner_cosmetic_access', {
        cosmetic: select.value, after_username: cursors.at(-1)
      });
      exclusive = access.exclusive;
      loaded = true;
      rule.textContent = exclusive ? 'Exclusive to the members listed below.' : 'Available to all members.';
      changeRule.textContent = exclusive ? 'Make public' : 'Make exclusive';
      const members = access.members.slice(0, 25);
      last = access.members.length > 25 ? members.at(-1) : null;
      list.replaceChildren(...members.map(member => {
        const item = document.createElement('li');
        item.className = 'owner-row';
        const label = document.createElement('span');
        label.textContent = '@' + member;
        const revoke = document.createElement('button');
        revoke.type = 'button';
        revoke.textContent = 'Revoke';
        revoke.setAttribute('aria-label', 'Revoke cosmetic access for @' + member);
        revoke.addEventListener('click', () => {
          void run(async () => {
            await grant(member, false);
            if (members.length === 1 && cursors.length > 1) cursors.pop();
            await load();
            return 'Access revoked for @' + member + '.';
          });
        });
        item.append(label, revoke);
        return item;
      }));
      previous.hidden = cursors.length < 2;
      next.hidden = !last;
      return members.length ? '' : 'No members have been granted access.';
    }

    async function run(action) {
      if (fields.disabled) return;
      fields.disabled = true;
      status.textContent = '';
      try {
        status.textContent = await action();
      } catch (error) {
        status.textContent = error.code === '22023' ? error.message : 'Could not update cosmetic access. Try again.';
      } finally {
        fields.disabled = false;
        changeRule.disabled = !loaded;
      }
    }

    function grant(member, allowed) {
      return rpc('dimension_owner_set_cosmetic_grant', {
        cosmetic: select.value, profile_username: member, allowed
      });
    }

    select.addEventListener('change', () => {
      loaded = false;
      cursors = [''];
      rule.textContent = '';
      list.replaceChildren();
      previous.hidden = next.hidden = true;
      void run(load);
    });

    changeRule.addEventListener('click', () => {
      void run(async () => {
        await rpc('dimension_owner_set_cosmetic_rule', { cosmetic: select.value, is_exclusive: !exclusive });
        await load();
        return exclusive ? 'Cosmetic is now exclusive.' : 'Cosmetic is now public.';
      });
    });

    form.addEventListener('submit', event => {
      event.preventDefault();
      const member = username.value.trim().toLowerCase().replace(/^@/, '');
      if (!member) return;
      void run(async () => {
        await grant(member, true);
        username.value = '';
        cursors = [''];
        await load();
        return 'Access granted to @' + member + '.';
      });
    });

    previous.addEventListener('click', () => {
      if (cursors.length > 1) cursors.pop();
      void run(load);
    });
    next.addEventListener('click', () => {
      if (last) cursors.push(last);
      void run(load);
    });
    panel.querySelector('[data-cosmetic-reload]').addEventListener('click', () => { void run(load); });
    void run(load);
  }

  window.dimensionCosmetics = { apply, admin, all };
})();

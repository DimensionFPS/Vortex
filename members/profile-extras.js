(() => {
  const presetIds = new Set(['none', 'minimal', 'after-dark', 'sakura']);

  function featuredCard(settings) {
    if (settings?.enabled !== true || !settings.title) return null;
    const destination = window.dimensionProfile.sectionUrl(settings.url);
    if (!destination) return null;
    const card = document.createElement('a');
    card.className = 'member-featured-link';
    card.href = destination;
    card.dataset.statsUrl = settings.url;
    card.target = '_blank';
    card.rel = 'ugc noopener noreferrer';
    const imageUrl = window.dimensionProfile.sectionUrl(settings.image);
    if (imageUrl) {
      const image = new Image();
      image.alt = '';
      image.loading = 'lazy';
      image.referrerPolicy = 'no-referrer';
      image.addEventListener('error', () => image.remove(), { once: true });
      image.src = imageUrl;
      card.append(image);
    }
    const copy = document.createElement('span');
    const title = document.createElement('strong');
    title.textContent = settings.title;
    copy.append(title);
    if (settings.description) {
      const description = document.createElement('span');
      description.textContent = settings.description;
      copy.append(description);
    }
    card.append(copy);
    return card;
  }

  function trackStats(container, username, request) {
    if (navigator.globalPrivacyControl || navigator.doNotTrack === '1' || document.prerendering) return;
    const counted = new Set();
    function record(link) {
      if (counted.has(link)) return;
      counted.add(link);
      const rpc = '/rest/v1/rpc/dimension_record_profile_event';
      void request(rpc, {
        method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile_username: username, link_url: link })
      }).catch(() => {});
    }
    record('');
    function recordClick(event) {
      if (event.type === 'auxclick' && event.button !== 1) return;
      const link = event.target.closest('a[data-stats-url]');
      if (link) record(link.dataset.statsUrl);
    }
    container.addEventListener('click', recordClick);
    container.addEventListener('auxclick', recordClick);
  }

  function editor(panel, changed) {
    const get = id => document.getElementById(id);
    const preset = get('profile-preset');
    const featuredToggle = get('featured-link-enabled');
    const fields = ['title', 'url', 'description', 'image'].map(key => [key, get('featured-link-' + key)]);
    const nowPlaying = get('profile-now-playing');
    const showcase = get('badge-showcase-enabled');
    const badgeList = get('badge-showcase-list');
    const preview = get('profile-private-preview');
    const stats = get('profile-stats');
    const shareButton = get('profile-preview-create');
    const revokeButton = get('profile-preview-revoke');
    const shareUrl = get('profile-preview-url');
    const shareStatus = get('profile-preview-status');
    const statsButton = get('profile-stats-refresh');
    const statsStatus = get('profile-stats-status');
    const statsLinks = get('profile-stats-links');
    const compare = get('compare-profile');
    const comparison = get('comparison-status');
    const differences = get('profile-diff');
    let comparisonId = 0;
    let available = [];
    let order = [];
    let client;
    let revision = 0;

    function drawBadges(focusId, action) {
      badgeList.replaceChildren();
      const labels = { ...window.dimensionBadges.labels, age: 'Member age' };
      const shown = order.filter(id => available.includes(id));
      const arrange = [...shown, ...available.filter(id => !shown.includes(id))];
      for (const id of arrange) {
        const row = document.createElement('li');
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = shown.includes(id);
        label.append(input, labels[id]);
        input.addEventListener('change', () => {
          order = input.checked ? [...order, id] : order.filter(badge => badge !== id);
          drawBadges(id, 'toggle');
          changed();
        });
        row.append(label);
        const index = shown.indexOf(id);
        for (const [name, step] of [['up', -1], ['down', 1]]) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = name === 'up' ? '↑' : '↓';
          button.setAttribute('aria-label', 'Move ' + labels[id] + ' ' + name);
          button.disabled = index < 0 || index + step < 0 || index + step >= shown.length;
          button.addEventListener('click', () => {
            const first = order.indexOf(id);
            const second = order.indexOf(shown[index + step]);
            [order[first], order[second]] = [order[second], order[first]];
            drawBadges(id, name);
            changed();
          });
          row.append(button);
        }
        badgeList.append(row);
        if (focusId === id) {
          const control = action === 'up' ? row.children[1] : action === 'down' ? row.children[2] : input;
          (control.disabled ? input : control).focus();
        }
      }
    }

    function read() {
      return {
        preset: preset.value, showNowPlaying: nowPlaying.checked, privatePreview: preview.checked, stats: stats.checked,
        badgeShowcase: { enabled: showcase.checked, order },
        featured: { enabled: featuredToggle.checked, ...Object.fromEntries(fields.map(([key, input]) => {
          const value = input.value.trim();
          return [key, ['url', 'image'].includes(key) && !featuredToggle.checked
            && !window.dimensionProfile.sectionUrl(value) ? '' : value];
        })) }
      };
    }

    function update() {
      get('featured-link-fields').hidden = !featuredToggle.checked;
      for (const [key, input] of fields) {
        input.disabled = !featuredToggle.checked;
        input.required = featuredToggle.checked && ['title', 'url'].includes(key);
        const valid = !input.value.trim() || !['url', 'image'].includes(key) || window.dimensionProfile.sectionUrl(input.value.trim());
        input.setCustomValidity(valid ? '' : 'Enter an HTTPS URL.');
      }
      badgeList.hidden = !showcase.checked;
      shareButton.disabled = !preview.checked;
      statsButton.disabled = !stats.checked;
      if (!preview.checked) shareUrl.hidden = true;
      if (!stats.checked) {
        statsStatus.textContent = '';
        statsLinks.replaceChildren();
      }
    }

    showcase.addEventListener('input', update);
    document.getElementById('featured-settings').addEventListener('input', update);
    panel.addEventListener('input', event => {
      if (badgeList.contains(event.target)) return;
      update();
      changed();
    });
    shareUrl.addEventListener('focus', () => shareUrl.select());
    async function run(button, status, name, render) {
      if (!client) return;
      const current = revision;
      button.disabled = true;
      status.textContent = 'Working…';
      try {
        const { data, error } = await client.rpc(name);
        if (current !== revision) return;
        if (error) throw error;
        render(data);
      } catch (error) {
        if (current === revision) status.textContent = error.code === '22023' ? error.message : 'Could not finish. Try again.';
      } finally {
        if (current === revision) {
          button.disabled = false;
          update();
        }
      }
    }

    function clearComparison() {
      comparisonId++;
      comparison.textContent = '';
      differences.replaceChildren();
    }

    function compareFields(before, after, path) {
      if (before === after) return;
      const nested = value => value && typeof value === 'object';
      if (nested(before) && nested(after) && Array.isArray(before) === Array.isArray(after)) {
        for (const key of new Set([...Object.keys(before),...Object.keys(after)])) {
          const name = Array.isArray(before) ? Number(key)+1 : key.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase();
          compareFields(before[key],after[key],path ? path+' › '+name : name);
        }
        return;
      }
      const row = document.createElement('li');
      const label = document.createElement('strong');
      label.textContent = path.charAt(0).toUpperCase()+path.slice(1);
      row.append(label);
      for (const [version,value] of [['Published',before],['Saved draft',after]]) {
        const line = document.createElement('div');
        line.textContent = version+' · '+(value == null ? 'Not set' : JSON.stringify(value));
        row.append(line);
      }
      differences.append(row);
    }
    compare.addEventListener('click', () => {
      clearComparison();
      const id = comparisonId;
      void run(compare, comparison, 'vortex_profile_changes', data => {
        if (id !== comparisonId) return;
        if (!data?.published) {
          comparison.textContent = 'No published version to compare yet.';
          return;
        }
        compareFields(data.published,data.draft,'');
        const count = differences.childElementCount;
        comparison.textContent = count ? count+(count===1?' change':' changes') : 'Your saved draft matches your published profile.';
      });
    });

    shareButton.addEventListener('click', () => void run(shareButton, shareStatus, 'dimension_create_profile_preview', data => {
      if (!preview.checked) {
        shareStatus.textContent = 'Save your draft to apply the change.';
        return;
      }
      const url = new URL('/' + data.username, location.origin);
      url.hash = 'draft=' + data.token;
      shareUrl.value = url.href;
      shareUrl.hidden = false;
      shareUrl.focus();
      shareStatus.textContent = 'Copy this link. It expires in 24 hours and shows your latest saved draft.';
    }));
    revokeButton.addEventListener('click', () => void run(revokeButton, shareStatus, 'dimension_revoke_profile_preview', () => {
      shareUrl.value = '';
      shareUrl.hidden = true;
      shareStatus.textContent = 'Preview link revoked.';
    }));
    statsButton.addEventListener('click', () => void run(statsButton, statsStatus, 'dimension_my_profile_stats', data => {
      statsStatus.textContent = new Intl.NumberFormat().format(data.views) + ' profile views in the last 30 days.';
      statsLinks.replaceChildren();
      for (const link of data.links) {
        const row = document.createElement('li');
        row.textContent = new Intl.NumberFormat().format(link.clicks) + ' clicks · ' + link.url;
        statsLinks.append(row);
      }
    }));
    return {
      load(extras, badges, memberSince, sessionClient) {
        revision++;
        clearComparison();
        compare.disabled = false;
        client = sessionClient;
        available = Object.keys(window.dimensionBadges.labels).filter(id => badges?.includes(id));
        if (window.dimensionBadges.accountAge(memberSince)) available.push('age');
        order = Array.isArray(extras?.badgeShowcase?.order) ? extras.badgeShowcase.order : available.slice();
        preset.value = presetIds.has(extras?.preset) ? extras.preset : 'none';
        featuredToggle.checked = extras?.featured?.enabled === true;
        for (const [key, input] of fields) input.value = extras?.featured?.[key] || '';
        nowPlaying.checked = extras?.showNowPlaying === true;
        showcase.checked = extras?.badgeShowcase?.enabled === true;
        preview.checked = extras?.privatePreview === true;
        stats.checked = extras?.stats === true;
        shareUrl.value = '';
        shareUrl.hidden = true;
        shareStatus.textContent = statsStatus.textContent = '';
        statsLinks.replaceChildren();
        revokeButton.disabled = !client;
        drawBadges();
        update();
      },
      clearComparison, read
    };
  }

  window.dimensionProfileExtras = { presetIds, featuredCard, trackStats, editor };
})();

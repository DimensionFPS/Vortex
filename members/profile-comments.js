(() => {
  const { username, config, request } = window.dimensionPublicProfileData || {};
  const sessionScript = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js';
  const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const colors = {
    panel: ['Comments panel color', '#181023'],
    card: ['Comment card color', '#120d1c'],
    text: ['Comment text color', '#d4c7e6'],
    accent: ['Comment accent color', '#d6adff'],
    border: ['Comment box border color', '#d6adff']
  };
  const ranges = {
    opacity: { label: 'Comments panel opacity', max: 100, initial: 65, unit: '%' },
    blur: { label: 'Comments panel blur', max: 24, initial: 12, unit: 'px' }
  };
  let clientPromise;

  function appearance(value) {
    const settings = {};
    for (const [key, [, fallback]] of Object.entries(colors)) {
      const color = value?.[key];
      settings[key] = typeof color === 'string' && /^#[a-f0-9]{6}$/i.test(color) ? color : fallback;
    }
    for (const [key, { max, initial }] of Object.entries(ranges)) {
      const setting = value?.[key];
      settings[key] = Number.isInteger(setting) && setting >= 0 && setting <= max ? setting : initial;
    }
    return settings;
  }

  function applyAppearance(section, value) {
    const settings = appearance(value);
    section.style.setProperty('--section-color', settings.panel);
    section.style.setProperty('--comment-action-ink', window.dimensionProfileLayout.luminance(settings.accent) >= .179 ? '#000' : '#fff');
    section.style.setProperty('--section-opacity', settings.opacity + '%');
    section.style.setProperty('--section-blur', settings.blur + 'px');
    for (const key of ['card', 'text', 'accent']) section.style.setProperty('--comment-' + key, settings[key]);
    if (settings.border === colors.border[1]) section.style.removeProperty('--comment-box-border');
    else section.style.setProperty('--comment-box-border', settings.border);
  }

  function editor(panel) {
    const fields = panel.querySelector('.profile-section-appearance-fields');
    const inputs = {};
    for (const [key, [caption]] of Object.entries(colors)) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'color';
      label.append(caption, input);
      fields.append(label);
      inputs[key] = input;
    }
    const updateReadouts = [];
    for (const [key, { label: caption, max, unit }] of Object.entries(ranges)) {
      const label = document.createElement('label');
      const readout = document.createElement('span');
      readout.className = 'section-setting-value';
      readout.setAttribute('aria-hidden', 'true');
      const input = document.createElement('input');
      input.type = 'range';
      input.min = 0;
      input.max = max;
      label.append(caption + ' ', readout, input);
      fields.append(label);
      inputs[key] = input;

      function updateReadout() {
        readout.textContent = input.value + unit;
        input.setAttribute('aria-valuetext', unit === 'px' ? input.value + ' pixels' : readout.textContent);
      }

      input.addEventListener('input', updateReadout);
      updateReadouts.push(updateReadout);
    }

    return {
      load(value) {
        const settings = appearance(value);
        for (const [key, input] of Object.entries(inputs)) input.value = settings[key];
        updateReadouts.forEach(update => update());
      },
      read() {
        return Object.fromEntries(Object.entries(inputs).map(([key, input]) =>
          [key, input.type === 'range' ? input.valueAsNumber : input.value]));
      }
    };
  }

  function sessionClient() {
    clientPromise ||= (async () => {
      if (!window.supabase) {
        const script = document.createElement('script');
        script.src = sessionScript;
        await new Promise(resolve => {
          const finish = () => {
            clearTimeout(timer);
            script.remove();
            resolve();
          };
          const timer = setTimeout(finish, 4000);
          script.addEventListener('load', finish, { once: true });
          script.addEventListener('error', finish, { once: true });
          document.head.append(script);
        });
      }
      return window.supabase?.createClient(config.url, config.publishableKey, {
        auth: { flowType: 'pkce', detectSessionInUrl: false }
      });
    })();
    return clientPromise;
  }

  async function rpc(name, args = {}) {
    const client = await sessionClient();
    let token;
    if (client) {
      let timer;
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Could not check your sign-in. Try again.')), 6000);
      });
      const { data, error } = await Promise.race([client.auth.getSession(), deadline]).finally(() => clearTimeout(timer));
      if (error) throw new Error('Could not check your sign-in. Try again.');
      token = data.session?.access_token;
    }
    if (name === 'vortex_community' && !token) {
      throw Error(args.action === 'bookmark' ? 'Sign in to save a profile.' : 'Sign in to report or block a member.');
    }
    const headers = { apikey: config.publishableKey, 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const response = await fetch(config.url + '/rest/v1/rpc/' + name, {
      method: 'POST', headers, cache: 'no-store', signal: AbortSignal.timeout(9000),
      body: JSON.stringify({ profile_username: username, ...args })
    });
    if (!response.ok) {
      const issue = await response.json().catch(() => ({}));
      throw new Error(['22023', '42501', 'P0001'].includes(issue.code) && issue.message
        ? issue.message : 'Could not reach comments. Try again.');
    }
    return response.status === 204 ? null : response.json();
  }

  function render(preview) {
    const section = document.createElement('section');
    section.className = 'member-profile-section member-profile-comments';
    section.dataset.sectionKind = 'comments';
    section.innerHTML = `
      <h2>Comments</h2>
      <div class="member-section-panel">
        <div class="member-comment-actions">
          <a data-comment-sign-in hidden>Sign in to comment</a>
        </div>
        <form class="member-comment-form" hidden>
          <label for="profile-comment-body">Write a comment</label>
          <textarea id="profile-comment-body" rows="3" placeholder="Leave a public comment…" maxlength="500" required></textarea>
          <div class="member-comment-actions">
            <small><span data-comment-count>0</span> / 500</small>
            <button type="submit">Post comment</button>
          </div>
        </form>
        <p class="member-comment-message" role="status"></p>
        <ol class="member-comment-list" aria-label="Profile comments"></ol>
        <button type="button" data-comment-more hidden>Load more comments</button>
        <button type="button" data-comment-retry hidden>Retry</button>
      </div>`;
    const form = section.querySelector('form');
    const body = form.querySelector('textarea');
    const post = form.querySelector('button');
    const status = section.querySelector('[role="status"]');
    const list = section.querySelector('ol');
    const signIn = section.querySelector('[data-comment-sign-in]');
    const more = section.querySelector('[data-comment-more]');
    const retry = section.querySelector('[data-comment-retry]');
    const counter = section.querySelector('[data-comment-count]');
    const returnPath = '/' + username + '#comments';
    let cursor;
    let busy = false;
    const avatarUrls = new Map();
    const avatarObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        avatarObserver.unobserve(entry.target);
        showAvatar(entry.target);
      }
    }, { rootMargin: '140px' }) : null;

    function showAvatar(element) {
      const path = element.dataset.avatar;
      if (!avatarUrls.has(path)) {
        avatarUrls.set(path, (window.vortexMedia.managed(path) ? fetch(window.vortexMedia.url(path)) : request('/storage/v1/object/dimension-avatars/' + encodeURIComponent(path)))
          .then(response => response.blob()).then(blob => URL.createObjectURL(blob)).catch(() => null));
      }
      void avatarUrls.get(path).then(url => {
        if (!url || !element.isConnected) return;
        const image = document.createElement('img');
        image.alt = '';
        image.decoding = 'async';
        image.addEventListener('load', () => element.replaceChildren(image), { once: true });
        image.src = url;
      });
    }

    function row(comment) {
      const item = document.createElement('li');
      const meta = document.createElement('div');
      meta.className = 'member-comment-meta';
      const author = document.createElement(comment.author_published ? 'a' : 'span');
      author.className = 'member-comment-author';
      const avatar = document.createElement('span');
      avatar.className = 'member-comment-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = Array.from(comment.author_name)[0]?.toLocaleUpperCase() || '?';
      const name = document.createElement('span');
      name.textContent = comment.author_name;
      author.append(avatar, name);
      if (comment.author_published) author.href = '/' + encodeURIComponent(comment.author_username);
      if (typeof comment.author_avatar === 'string' && /^[a-f0-9-]{36}[.](jpg|png|webp|gif)$/i.test(comment.author_avatar)) {
        avatar.dataset.avatar = comment.author_avatar;
        if (avatarObserver) avatarObserver.observe(avatar);
        else showAvatar(avatar);
      }
      meta.append(author);
      if (comment.created_at) {
        const date = document.createElement('time');
        date.dateTime = comment.created_at;
        date.textContent = dates.format(new Date(comment.created_at));
        meta.append(date);
      }

      if (comment.can_remove) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Remove';
        remove.setAttribute('aria-label', 'Remove comment by ' + comment.author_name);
        remove.addEventListener('click', async () => {
          if (busy || !await window.vortexCommunity.review('Remove comment?', 'This will delete the comment from this profile.', 'Remove')) return;
          void run(async () => {
            await rpc('dimension_remove_profile_comment', { comment_id: comment.id });
            avatarObserver?.unobserve(avatar);
            item.remove();
            status.textContent = 'Comment removed.';
            (list.querySelector('button, a') || (form.hidden ? section.querySelector('h2') : body)).focus();
          });
        });
        meta.append(remove);
      }
      const text = document.createElement('p');
      text.textContent = comment.body;
      item.append(meta, text);
      if (!preview && comment.id) window.vortexCommunity.actions(item,rpc,comment.author_username,comment.id);
      return item;
    }

    async function load(before) {
      retry.hidden = true;
      const state = await rpc('dimension_profile_comments', before ? { before_id: before } : {});
      const enabled = state?.enabled === true;
      form.hidden = !state?.can_post;
      signIn.hidden = !enabled || (state.signed_in && !state.needs_profile);
      signIn.textContent = state?.needs_profile ? 'Publish a profile to comment' : 'Sign in to comment';
      signIn.href = state?.needs_profile ? '/editor' : '/editor?' + new URLSearchParams({ returnTo: returnPath });
      if (!before || !enabled) {
        avatarObserver?.disconnect();
        list.replaceChildren();
      }
      const rows = state?.items || [];
      list.append(...rows.map(row));
      cursor = rows.at(-1)?.id;
      more.hidden = !state?.more || !cursor;
      status.textContent = !enabled ? 'Comments are unavailable.' : list.childElementCount ? ''
        : 'No comments yet.';
    }

    async function run(action, retryable = false) {
      if (busy) return;
      busy = true;
      for (const button of [post, more, retry]) button.disabled = true;
      try {
        await action();
      } catch (error) {
        status.textContent = error instanceof TypeError || error.name === 'TimeoutError'
          ? 'Could not reach comments. Try again.' : error.message;
        retry.hidden = !retryable;
      } finally {
        busy = false;
        for (const button of [post, more, retry]) button.disabled = false;
      }
    }

    if (preview) {
      form.hidden = false;
      form.inert = true;
      body.placeholder = 'Write a comment…';
      list.append(row({ author_name: 'Example member', body: 'This is how comments will look.' }));
      return section;
    }

    body.addEventListener('input', () => { counter.textContent = body.value.length; });
    form.addEventListener('submit', event => {
      event.preventDefault();
      const comment = body.value.trim();
      if (!comment) {
        status.textContent = 'Write a comment before posting.';
        return;
      }
      void run(async () => {
        await rpc('dimension_add_profile_comment', { comment_body: comment });
        if (body.value.trim() === comment) body.value = '';
        counter.textContent = body.value.length;
        await load();
        status.textContent = 'Comment posted.';
        if (!form.hidden) body.focus();
      }, true);
    });
    more.addEventListener('click', () => { void run(() => load(cursor), true); });
    retry.addEventListener('click', () => { void run(() => load(), true); });

    function start() {
      status.textContent = 'Loading comments…';
      void run(() => load(), true);
    }

    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        start();
      }, { rootMargin: '160px' });
      observer.observe(section);
    } else start();

    return section;
  }

  window.dimensionProfileComments = { render, applyAppearance, editor, rpc };
})();

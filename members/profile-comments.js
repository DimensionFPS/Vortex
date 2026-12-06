(() => {
  const { username, config } = window.dimensionPublicProfileData;
  const sessionScript = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js';
  const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  let clientPromise;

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
    const headers = { apikey: config.publishableKey, 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const response = await fetch(config.url + '/rest/v1/rpc/' + name, {
      method: 'POST', headers, cache: 'no-store', signal: AbortSignal.timeout(9000),
      body: JSON.stringify({ profile_username: username, ...args })
    });
    if (!response.ok) {
      const issue = await response.json().catch(() => ({}));
      throw new Error(['22023', '42501'].includes(issue.code) && issue.message
        ? issue.message : 'Could not reach comments. Try again.');
    }
    return response.status === 204 ? null : response.json();
  }

  function render() {
    const section = document.createElement('section');
    section.className = 'member-profile-section member-profile-comments';
    section.dataset.sectionKind = 'comments';
    section.innerHTML = `
      <h2>Comments</h2>
      <div class="member-section-panel">
        <div class="member-comment-actions">
          <a data-comment-sign-in hidden>Sign in to comment</a>
          <button type="button" data-comment-toggle hidden></button>
        </div>
        <form class="member-comment-form" hidden>
          <label for="profile-comment-body">Write a comment</label>
          <textarea id="profile-comment-body" rows="3" maxlength="500" required></textarea>
          <div class="member-comment-actions">
            <button type="submit">Post comment</button>
            <small><span data-comment-count>0</span>/500</small>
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
    const toggle = section.querySelector('[data-comment-toggle]');
    const more = section.querySelector('[data-comment-more]');
    const retry = section.querySelector('[data-comment-retry]');
    const counter = section.querySelector('[data-comment-count]');
    const returnPath = '/u/' + username + '#comments';
    let cursor;
    let enabled;
    let busy = false;

    function row(comment) {
      const item = document.createElement('li');
      const meta = document.createElement('div');
      meta.className = 'member-comment-meta';
      const author = document.createElement(comment.author_published ? 'a' : 'span');
      author.textContent = comment.author_name;
      if (comment.author_published) author.href = '/u/' + encodeURIComponent(comment.author_username);
      const date = document.createElement('time');
      date.dateTime = comment.created_at;
      date.textContent = dates.format(new Date(comment.created_at));
      meta.append(author, date);

      if (comment.can_remove) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Remove';
        remove.setAttribute('aria-label', 'Remove comment by ' + comment.author_name);
        remove.addEventListener('click', () => {
          if (busy || !window.confirm('Remove this comment?')) return;
          void run(async () => {
            await rpc('dimension_remove_profile_comment', { comment_id: comment.id });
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
      return item;
    }

    async function load(before) {
      retry.hidden = true;
      const state = await rpc('dimension_profile_comments', before ? { before_id: before } : {});
      enabled = state?.enabled === true;
      form.hidden = !state?.can_post;
      toggle.hidden = !state?.can_manage;
      toggle.textContent = enabled ? 'Turn off comments' : 'Turn on comments';
      signIn.hidden = !enabled || (state.signed_in && !state.needs_profile);
      signIn.textContent = state?.needs_profile ? 'Publish a profile to comment' : 'Sign in to comment';
      signIn.href = state?.needs_profile ? '/members/' : '/members/?' + new URLSearchParams({ returnTo: returnPath });
      if (!before || !enabled) list.replaceChildren();
      const rows = state?.items || [];
      list.append(...rows.map(row));
      cursor = rows.at(-1)?.id;
      more.hidden = !state?.more || !cursor;
      status.textContent = !enabled ? 'Comments are turned off.' : list.childElementCount ? ''
        : 'No comments yet.';
    }

    async function run(action, retryable = false) {
      if (busy) return;
      busy = true;
      for (const button of [post, toggle, more, retry]) button.disabled = true;
      try {
        await action();
      } catch (error) {
        status.textContent = error instanceof TypeError || error.name === 'TimeoutError'
          ? 'Could not reach comments. Try again.' : error.message;
        retry.hidden = !retryable;
      } finally {
        busy = false;
        for (const button of [post, toggle, more, retry]) button.disabled = false;
      }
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
    toggle.addEventListener('click', () => {
      void run(async () => {
        await rpc('dimension_set_profile_comments', { enabled: !enabled });
        await load();
        if (!toggle.hidden) toggle.focus();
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

  window.dimensionProfileComments = { render };
})();

(() => {
  const el = (tag, text = '') => {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  };
  function review(title, description, submitLabel, reason = false) {
    const dialog = el('dialog');
    dialog.className = 'community-review';
    dialog.setAttribute('aria-labelledby', 'review-heading');
    dialog.setAttribute('aria-describedby', 'review-description');
    const form = el('form');
    form.method = 'dialog';
    const heading = el('h2', title);
    heading.id = 'review-heading';
    const info = el('p', description);
    info.id = 'review-description';
    form.append(heading, info);
    const field = reason && el('textarea');
    if (field) {
      field.setAttribute('aria-label', 'Reason for report');
      field.placeholder = 'Describe what happened…';
      field.setAttribute('aria-required', 'true');
      field.maxLength = 500;
      const error = el('p');
      error.setAttribute('role', 'alert');
      field.oninput = () => { error.textContent = ''; field.removeAttribute('aria-invalid'); };
      form.onsubmit = event => {
        if (field.value.trim().length >= 3) return;
        event.preventDefault();
        error.textContent = 'Enter at least 3 characters.';
        field.setAttribute('aria-invalid','true');
        field.focus();
      };
      form.append(field, error);
    }
    const cancel = el('button', 'Cancel');
    cancel.type = 'button';
    cancel.onclick = () => dialog.close();
    const submit = el('button', submitLabel);
    submit.value = 'ok';
    form.append(cancel, submit);
    dialog.append(form);
    document.body.append(dialog);
    return new Promise(resolve => {
      dialog.onclose = () => {
        dialog.remove();
        resolve(dialog.returnValue === 'ok' && (field ? field.value.trim() : true));
      };
      dialog.showModal();
    });
  }

  function button(text, action) {
    const b = el('button', text);
    b.type = 'button';
    b.onclick = async () => {
      b.disabled = true;
      const box = b.closest('.vortex-community');
      box.querySelector(':scope > [role="alert"]')?.remove();
      try { await action(); }
      catch (error) {
        const warning = el('p', error.message || 'Please try again.');
        warning.setAttribute('role', 'alert');
        box.append(warning);
      } finally {
        b.disabled = false;
        if (document.activeElement === document.body && b.isConnected) b.focus({preventScroll:true});
      }
    };
    return b;
  }
  function panel(title) {
    const box = el('details');
    box.className = 'editor-disclosure vortex-community';
    box.append(el('summary', title));
    return box;
  }
  function link(username, name) {
    const a = el('a', (name ? name + ' · ' : '') + '@' + username);
    a.href = '/' + encodeURIComponent(username);
    return a;
  }
  function actions(parent, rpc, subject, reference) {
    const box = panel(reference ? 'Safety' : 'Save or report profile');
    if (!reference) {
      const bookmark = button('Save privately',async () => {
        await rpc('vortex_community',{action:'bookmark'});
        bookmark.textContent = 'Saved in Privacy & Explore';
      });
      box.append(bookmark);
    }
    const report = button(reference ? 'Report comment' : 'Report profile', async () => {
      const detail = await review(report.textContent, 'What should the Vortex owner review? Use 3–500 characters.', 'Send report', true);
      if (!detail) return;
      await rpc('vortex_community', {action:'report', reference, detail});
      const status = el('span', 'Report submitted');
      status.setAttribute('role', 'status');
      report.replaceWith(status);
      box.querySelector('summary').focus({preventScroll:true});
    });
    box.append(report);
    if (subject) box.append(button('Block @' + subject, async () => {
      if (!await review('Block @' + subject + '?', 'You won’t be able to comment on each other’s profiles or see each other in Explore. Public links still work.', 'Block')) return;
      await rpc('vortex_community', {action:'block', subject, reference});
      location.reload();
    }));
    parent.append(box);
  }
  function editor(client) {
    const host = document.getElementById('community-settings');
    if (!host) return;
    const rpc = async (action, subject, reference) => {
      const {data,error} = await client.rpc('vortex_community', {action,subject,reference});
      if (error) throw error;
      if (!data) throw Error('Community tools require a connected member account.');
      return data;
    };
    const content = el('div');
    host.replaceChildren(el('summary','Privacy & Explore'),content);
    async function load() {
      const state = await rpc('settings');
      content.replaceChildren(el('p', 'Published links stay public. Explore is optional and only shows published profiles to members. Changes take effect immediately.'));
      content.append(button(state.listed ? 'Remove me from Explore' : 'List me in Explore', async () => {
        await rpc(state.listed ? 'unlist' : 'list');
        await load();
      }));
      for (const user of state.blocked || []) content.append(button('Unblock @'+user, async () => {
        await rpc('unblock',user);
        await load();
      }));
      content.append(el('p','Includes private drafts, published settings, social links, comments, reports, preferences, achievements, 30 days of stats and media paths. Files and device-only styles are excluded. Keep this JSON private.'));
      content.append(button('Download account data',async () => {
        const {data,error} = await client.rpc('vortex_account_export');
        if (error || !data) throw Error('Could not prepare the account export. Please try again.');
        if (!host.contains(content)) return;
        const a = el('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
        a.download = 'vortex-account.json';
        a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      }));
      if (state.bookmarks?.length) content.append(el('h4','Private bookmarks'));
      for (const subject of state.bookmarks || []) {
        const row = el('div');
        row.append(link(subject),button('Forget',async () => {
          await rpc('forget',subject);
          await load();
        }));
        content.append(row);
      }
      const directory = el('div');
      content.append(button('Explore members',async () => {
        async function page(offset) {
          const users = await rpc('explore',undefined,offset);
          directory.replaceChildren();
          if (offset) directory.append(button('Previous',()=>page(offset-60)));
          if (!users.length) return directory.append(el('p',offset ? 'End of directory.' : 'No members listed yet.'));
          directory.append(button('Random profile', async () => {
            const [user] = await rpc('random');
            if (user) location.assign('/'+encodeURIComponent(user.username));
          }));
          users.forEach(user => directory.append(link(user.username,user.name)));
          if (users.length===60) directory.append(button('Next',()=>page(offset+60)));
        }
        await page(0);
      }),directory);
    }
    host.ontoggle = () => {
      if (host.open) load().catch(() => content.replaceChildren(el('p','Community tools unavailable. Reopen to retry.')));
    };
  }
  function admin(dashboard, rpc) {
    const box = panel('Moderation queue');
    const list = el('div');
    dashboard.prepend(box);
    box.append(button('Refresh reports', load),list);
    async function load() {
      const {reports,suspended} = await rpc('vortex_community',{action:'queue'});
      list.replaceChildren();
      if (!reports?.length) list.append(el('p','No open reports.'));
      for (const item of reports || []) {
        const row = el('section');
        if (item.is_comment) row.append(el('strong',item.author_handle ? 'Comment by @'+item.author_handle : 'Comment author unavailable'));
        row.append(el('p',item.is_comment ? 'Posted on' : 'Reported profile'),link(item.username),el('p',new Date(item.created).toLocaleString()),el('p',item.reason));
        const decision = (label,action) => button(label,async () => {
          if (!await review(label + '?', 'This will also close the report.', label)) return;
          await rpc('vortex_community',{action,reference:item.id});
          await load();
        });
        if (item.is_comment) row.append(el('blockquote',item.evidence),decision('Remove comment','remove'));
        else row.append(decision('Suspend Explore listing','delist'));
        row.append(decision('Dismiss','dismiss'));
        list.append(row);
      }
      for (const subject of suspended || []) list.append(button('Allow @'+subject+' to opt in again',async () => {
        await rpc('vortex_community',{action:'restore',subject});
        await load();
      }));
    }
    box.ontoggle = () => {
      if (box.open) load().catch(() => list.replaceChildren(el('p','Unable to load reports. Try refreshing.')));
    };
  }
  window.vortexCommunity = {actions,editor,admin,review};
})();

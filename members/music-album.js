(() => {
  const limit = 5;
  const coverTypes = ['image/jpeg', 'image/png', 'image/webp'];

  function songs(profile) {
    const album = profile?.musicAlbum;
    return album?.enabled === true && Array.isArray(album.tracks)
      ? album.tracks.filter(song => song?.title && song.track).slice(0, limit) : [];
  }

  function render(songs, loadCover, play, selected = 0) {
    if (!songs.length) return null;
    const section = document.createElement('section');
    section.className = 'member-album';
    section.setAttribute('aria-label', 'Music album');
    const row = document.createElement('div');
    row.className = 'member-album-covers';
    const title = document.createElement('p');
    title.className = 'member-album-title';
    title.setAttribute('aria-live', 'polite');
    const status = document.createElement('p');
    status.className = 'member-album-status';
    status.setAttribute('role', 'status');

    const buttons = songs.map((song, index) => {
      const button = document.createElement('button');
      button.className = 'member-album-cover';
      button.type = 'button';
      button.setAttribute('aria-label', 'Play ' + song.title);
      const art = document.createElement('span');
      art.className = 'member-album-art';
      art.setAttribute('aria-hidden', 'true');
      art.textContent = '♫';
      button.append(art);
      if (song.cover) {
        void Promise.resolve(loadCover(song.cover)).then(async blob => {
          if (!blob) return;
          const image = new Image();
          image.alt = '';
          const url = URL.createObjectURL(blob);
          try {
            image.src = url;
            await image.decode();
            art.replaceChildren(image);
          } finally {
            URL.revokeObjectURL(url);
          }
        }).catch(() => {});
      }
      button.addEventListener('click', async () => {
        select(index);
        status.textContent = '';
        if (!await play(song) && button.getAttribute('aria-pressed') === 'true') {
          status.textContent = 'Could not play this song. Try again.';
        }
      });
      row.append(button);
      return button;
    });

    function select(index) {
      for (const [position, button] of buttons.entries()) button.setAttribute('aria-pressed', String(position === index));
      title.textContent = songs[index].title;
    }

    select(selected);
    section.append(row, title, status);
    return section;
  }

  async function coverImage(file) {
    if (!coverTypes.includes(file.type) || file.size > 5000000) throw new Error('Choose a JPG, PNG, or WebP cover up to 5 MB.');
    const bitmap = await createImageBitmap(file).catch(() => {
      throw new Error('Could not read the album cover.');
    });
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 480;
      const size = Math.min(bitmap.width, bitmap.height);
      canvas.getContext('2d').drawImage(bitmap, (bitmap.width - size) / 2, (bitmap.height - size) / 2,
        size, size, 0, 0, 480, 480);
      const image = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .85));
      if (image?.type !== 'image/webp') throw new Error('Could not prepare the album cover.');
      return image;
    } finally {
      bitmap.close();
    }
  }

  function editor(panel, changed) {
    const enabled = panel.querySelector('#show-music-album');
    const upload = panel.querySelector('#album-add-song');
    const list = panel.querySelector('.editor-album-tracks');
    const note = panel.querySelector('.editor-album-note');
    let tracks = [];
    let revision = 0;
    let configured = false;
    let checking = false;

    function draw() {
      list.replaceChildren();
      upload.disabled = checking || tracks.length >= limit;
      for (const song of tracks) {
        const item = document.createElement('div');
        item.className = 'editor-album-song';
        const name = document.createElement('input');
        name.type = 'text';
        name.required = true;
        name.maxLength = 80;
        name.pattern = '.*\\S.*';
        name.value = song.title;
        const label = document.createElement('label');
        label.append('Song title', name);
        name.addEventListener('input', () => { song.title = name.value; changed(); });

        const cover = document.createElement('input');
        cover.type = 'file';
        cover.accept = coverTypes.join(',');
        const coverField = document.createElement('label');
        const coverCaption = document.createTextNode('');
        coverField.append(coverCaption, cover);
        const removeCover = document.createElement('button');
        removeCover.type = 'button';
        removeCover.textContent = 'Remove cover';

        function updateCover() {
          coverCaption.textContent = song.cover ? 'Replace cover' : 'Cover art (optional)';
          removeCover.hidden = !song.cover;
        }

        cover.addEventListener('change', () => {
          const file = cover.files[0];
          if (!file) return;
          if (!coverTypes.includes(file.type) || file.size > 5000000) {
            note.textContent = 'Choose a JPG, PNG, or WebP cover up to 5 MB.';
            cover.value = '';
            return;
          }
          song.cover = file;
          note.textContent = '';
          updateCover();
          changed();
        });
        removeCover.addEventListener('click', () => {
          song.cover = null;
          cover.value = '';
          updateCover();
          cover.focus();
          changed();
        });
        updateCover();

        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Remove song';
        remove.setAttribute('aria-label', 'Remove ' + song.title);
        name.addEventListener('input', () => remove.setAttribute('aria-label', 'Remove ' + name.value));
        remove.addEventListener('click', () => {
          tracks = tracks.filter(item => item !== song);
          draw();
          upload.focus();
          changed();
        });
        const actions = document.createElement('div');
        actions.className = 'editor-album-actions';
        actions.append(removeCover, remove);
        item.append(label, coverField, actions);
        list.append(item);
      }
    }

    enabled.addEventListener('input', changed);
    upload.addEventListener('change', async () => {
      const files = [...upload.files];
      upload.value = '';
      if (!files.length) return;
      if (tracks.length + files.length > limit) {
        note.textContent = 'Add up to five songs.';
        return;
      }
      const current = revision;
      checking = true;
      upload.disabled = true;
      try {
        for (const file of files) await window.dimensionMusicUpload.checkFile(file);
        if (current !== revision) return;
        tracks.push(...files.map(file => ({ title: file.name.replace(/\.mp3$/i, '').trim().slice(0, 80) || 'Untitled song', track: file, cover: null })));
        note.textContent = '';
        draw();
        changed();
      } catch (error) {
        if (current === revision) note.textContent = error.message;
      } finally {
        if (current === revision) {
          checking = false;
          upload.disabled = tracks.length >= limit;
        }
      }
    });

    return {
      load(album) {
        revision++;
        configured = Boolean(album);
        checking = false;
        enabled.checked = album?.enabled === true;
        tracks = (album?.tracks || []).map(song => ({ ...song }));
        note.textContent = '';
        draw();
      },
      songs() {
        return enabled.checked ? tracks : [];
      },
      isChecking: () => checking,
      hasSettings() {
        return configured || enabled.checked || tracks.length > 0;
      },
      async upload(client, uploaded, progress) {
        const saved = [];
        for (const song of tracks) {
          let { title, track, cover } = song;
          if (track instanceof File) {
            track = await window.dimensionMusicUpload.upload(client, track, percent => progress(title, percent));
            uploaded.tracks.push(track);
          }
          if (cover instanceof File) {
            const image = await coverImage(cover);
            cover = crypto.randomUUID() + '.webp';
            const { error } = await client.storage.from('dimension-avatars').upload(cover, image, { contentType: 'image/webp', cacheControl: '60' });
            if (error) throw new Error('Could not upload the album cover. Try again.');
            uploaded.covers.push(cover);
          }
          saved.push({ title: title.trim(), track, cover });
        }
        return { enabled: enabled.checked, tracks: saved };
      }
    };
  }

  window.dimensionMusicAlbum = { songs, render, editor };
})();

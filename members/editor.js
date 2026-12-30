(() => {
  const editor = document.getElementById('editor');
  const form = document.getElementById('profile-form');
  const status = document.getElementById('editor-status');
  const preview = document.getElementById('profile-preview');
  const previewMusic = document.getElementById('preview-music');
  const extras = window.dimensionProfileExtras.editor(document.getElementById('profile-extras'), renderPreview);
  let disconnectNowPlaying;
  const musicAlbum = window.dimensionMusicAlbum;
  const album = musicAlbum.editor(document.getElementById('music-album-settings'), updateAlbum,
    style => musicAlbum.applyAppearance(albumPreview, style));
  let albumPreview;
  let selectedAlbumTrack;
  const previewAudio = window.dimensionMusicPlayer.createAudio();
  const previewVisualizer = window.dimensionMusicPlayer.visualizer(previewAudio);
  const publicLink = document.getElementById('public-profile-link');
  const unpublish = document.getElementById('unpublish-profile');
  const username = document.getElementById('username');
  const displayName = document.getElementById('display-name');
  const nameEffect = document.getElementById('name-effect');
  const nameParticles = document.getElementById('name-particles');
  const anilist = window.dimensionAniList?.editor(form);
  if (!anilist) document.getElementById('anilist-settings').hidden = true;
  const backgroundEffect = document.getElementById('background-effect');
  const effects = window.dimensionProfileEffects;
  const showEffects = effects.player(document.getElementById('preview-effects'));
  for (const [value, label] of effects.options) backgroundEffect.add(new Option(label, value));
  const typingSettings = document.getElementById('typing-settings');
  const typingSpeed = document.getElementById('typing-speed');
  const typingSpeedValue = document.getElementById('typing-speed-value');
  const glowParts = document.getElementById('glow-parts');
  const profileView = window.dimensionProfile;
  for (const [value, label] of profileView.nameParticleOptions) nameParticles.add(new Option(label, value));
  const particleColors = profileView.nameParticleColorEditor(document.getElementById('particle-color-settings'), nameParticles);
  const frameStyle = document.getElementById('photo-frame-style');
  const frameColor = document.getElementById('photo-frame-color');
  const frameWidth = document.getElementById('photo-frame-width');
  const frameOptions = document.getElementById('photo-frame-options');
  const frameWidthValue = document.getElementById('photo-frame-width-value');
  const frameFields = frameStyle.closest('.editor-frame-fields');
  const visualizerStyle = document.getElementById('visualizer-style');
  const visualizerSensitivity = document.getElementById('visualizer-sensitivity');
  const visualizerColor = document.getElementById('visualizer-color');
  const layout = window.dimensionProfileLayout.editor(document.getElementById('profile-layout-settings'));
  const cursor = window.dimensionCursor;
  const cursorPanel = document.getElementById('cursor-settings');
  const hideCursor = document.getElementById('hide-cursor');
  const cursorTrail = document.getElementById('cursor-trail');
  for (const [value, label] of cursor.trails) cursorTrail.add(new Option(label, value));
  const cursorColor = document.getElementById('cursor-color');
  const cursorHotspot = document.getElementById('cursor-hotspot');
  const cursorFile = document.getElementById('cursor-file');
  const cursorImage = document.getElementById('cursor-image');
  const removeCursor = document.getElementById('remove-cursor');
  const cursorHotspotRow = document.getElementById('cursor-hotspot-row');
  const previewCursor = cursor.player(preview);
  const fileInput = document.getElementById('avatar');
  const trackInput = document.getElementById('track');
  const backgroundInput = document.getElementById('background');
  const backgroundStatus = document.getElementById('background-status');
  const backgroundAction = document.getElementById('background-action');
  const removeBackground = document.getElementById('remove-background');
  const backgrounds = window.dimensionBackground;
  const showBackground = backgrounds.player(
    document.getElementById('preview-background'), document.getElementById('preview-background-toggle')
  );
  const showEntryBackground = backgrounds.player(document.getElementById('entry-preview-background'));
  const removeTrack = document.getElementById('remove-track');
  const removePhoto = document.getElementById('remove-avatar');
  const photoThumbnail = document.getElementById('avatar-thumbnail');
  const photoStatus = document.getElementById('avatar-status');
  const photoAction = document.getElementById('avatar-action');
  const trackStatus = document.getElementById('track-status');
  const trackAction = document.getElementById('track-action');
  const entryBackground = document.getElementById('entry-background');
  const entryColorValue = document.getElementById('entry-color-value');
  const entryPreview = document.getElementById('entry-preview');
  const resetEntryColor = document.getElementById('reset-entry-color');
  const openingAnimation = document.getElementById('opening-animation');
  const audioVisualizer = document.getElementById('audio-visualizer');
  const sectionIconColor = document.getElementById('section-icon-color');
  const previewOpening = document.getElementById('preview-opening');
  const entryPreviewName = document.getElementById('entry-preview-name');
  const sectionsEditor = window.dimensionSectionsEditor;
  const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
  let state = null;
  let previewUrl = null;
  let savedPhotoUrl = null;
  let photoRequest = 0;
  let anilistPreview;

  const editorNav = editor.querySelector('.editor-sidebar nav');
  const viewLinks = Array.from(editorNav.querySelectorAll('a[href^="#"]'));
  const groups = Array.from(form.querySelectorAll('.editor-layout > .editor-group'));
  const defaultView = 'profile-settings';

  function showView(id, moveFocus = false) {
    const link = viewLinks.find(item => item.hash === '#' + id);
    if (!link) return;
    form.dataset.view = id;
    for (const group of groups) group.hidden = group.id !== id;
    for (const item of viewLinks) {
      if (item === link) item.setAttribute('aria-current', 'location');
      else item.removeAttribute('aria-current');
    }
    if (moveFocus && !editor.hidden) {
      const target = document.getElementById(id);
      target.focus({ preventScroll: true });
      const top = target.getBoundingClientRect().top;
      if (top < parseFloat(getComputedStyle(target).scrollMarginTop) || top > window.innerHeight / 2) {
        target.scrollIntoView({ block: 'start' });
      }
    }
  }

  function applyLocks(unavailable) {
    for (const [control, kind] of [
        [openingAnimation, 'openingAnimation'], [backgroundEffect, 'backgroundEffect'],
        [nameEffect, 'nameEffect'], [nameParticles, 'nameParticles'],
        [cursorTrail, 'cursorSettings.trail'], [frameStyle, 'profileBorder.style'], [visualizerStyle, 'visualizerStyle']
      ]) window.dimensionCosmetics.apply(control, kind, unavailable);
  }

  function refreshRewards(current) {
    if (state !== current) return;
    window.vortexRewards.member(current.client, result => {
      if (state !== current) return;
      current.pins = result.pins;
      const inventory = document.getElementById('inventory');
      const effects = new Set(result.items.filter(row => row.earned).flatMap(row => row.effects));
      inventory.replaceChildren();
      if (effects.size) {
        const heading = document.createElement('h3');
        heading.textContent = 'Unlocked effects';
        inventory.append(heading);
        for (const effect of effects) {
          const [kind, value] = effect.split(':');
          const target = {openingAnimation, backgroundEffect, nameEffect, nameParticles,
            'cursorSettings.trail':cursorTrail, 'profileBorder.style':frameStyle, visualizerStyle}[kind];
          if (!target) continue;
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = kind.replace(/([a-z])([A-Z])/g,'$1 $2') + ' / ' + value;
          button.onclick = () => jump(target);
          inventory.append(button);
        }
      }
      applyLocks(new Set(result.locked));
      renderPreview();
    });
  }

  const search = document.getElementById('find-setting');
  const dirty = document.getElementById('dirty');
  form.addEventListener('input', event => {
    if (state && !form.inert && event.target.closest('.editor-group') && !state.history?.tracks(event.target)) {
      state.otherEdits = true;
      dirty.hidden = false;
    }
  });
  form.addEventListener('click', event => {
    if (state && event.target.closest('#remove-avatar,#remove-track,#remove-background,#remove-cursor,#reset-profile-buttons')) {
      state.otherEdits = true;
      dirty.hidden = false;
    }
  });
  const matches = document.getElementById('matches');
  function jump(control) {
    if (control?.id === 'profile-preset') control = form.querySelector('.looks [aria-pressed=true]') || control;
    const group = control?.closest('.editor-group');
    if (!group) return;
    search.value = '';
    matches.hidden = true;
    viewLinks.find(link => link.hash === '#' + group.id).click();
    for (let node = control; node && node !== group; node = node.parentElement) {
      if (node.tagName === 'DETAILS') node.open = true;
    }
    const target = control.getClientRects().length && !control.disabled ? control :
      control.closest('details')?.querySelector('summary') || group;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center'});
  }

  function findSettings() {
    const words = search.value.toLowerCase().trim().split(/\s+/);
    matches.replaceChildren();
    matches.hidden = !words[0];
    if (matches.hidden) return;
    const seen = new Set();
    for (const group of groups) {
      const title = group.querySelector('legend').textContent;
      for (const field of [group, ...group.querySelectorAll('summary,input,select,textarea')]) {
        if (field.type === 'hidden') continue;
        const label = field === group ? title : field.tagName === 'SUMMARY' ? field.textContent :
          field.getAttribute('aria-label') || field.labels?.[0]?.firstChild?.textContent.trim() ||
          field.labels?.[0]?.lastChild?.textContent.trim() || field.id.replaceAll('-', ' ');
        const key = title + ' ' + label;
        const terms = [key, field.id.replaceAll('-', ' '), field.closest('details')?.querySelector('summary')?.textContent,
          field.tagName === 'SELECT' ? field.textContent : ''].join(' ').toLowerCase();
        if (!label || seen.has(key) || !words.every(word => terms.includes(word))) continue;
        seen.add(key);
        const result = document.createElement('button');
        result.type = 'button';
        result.textContent = field === group ? title : title + ' / ' + label;
        result.onclick = () => jump(field);
        matches.append(result);
      }
    }
    if (!matches.childElementCount) matches.textContent = 'No matching settings';
  }
  search.oninput = findSettings;
  search.onkeydown = event => {
    if (event.key === 'Enter') matches.querySelector('button')?.click();
    if (event.key === 'Escape') { search.value = ''; findSettings(); }
  };
  editor.addEventListener('click', event => {
    if (!event.target.closest('.studio-search,#matches')) matches.hidden = true;
  });
  search.onfocus = findSettings;
  const pick = document.getElementById('pick-setting');
  const compact = document.getElementById('compact-preview');
  const canvas = editor.querySelector('.editor-preview-content');
  const tablet = document.getElementById('tablet-preview');
  for (const [button,size,other,otherSize] of [[compact,'compact',tablet,'tablet'],[tablet,'tablet',compact,'compact']]) {
    button.onclick = () => {
      canvas.classList.remove(otherSize);
      other.setAttribute('aria-pressed','false');
      button.setAttribute('aria-pressed',String(canvas.classList.toggle(size)));
    };
  }
  document.addEventListener('keydown',event => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's' || event.altKey ||
        editor.hidden || !state || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    if (!form.inert && !event.repeat) form.requestSubmit(form.querySelector('[value="draft"]'));
  });
  function checkRow(label, value, warning) {
    const row = document.createElement('li');
    const detail = document.createElement('span');
    detail.textContent = value;
    row.append(label, detail);
    if (warning) row.className = 'warning';
    return row;
  }

  function checks() {
    const files = [fileInput.files[0],trackInput.files[0],backgroundSelection?.file,
      ...album.pendingFiles(),...sectionsEditor.pendingPhotos()].filter(Boolean).sort((a,b) => b.size-a.size);
    const mb = files.reduce((n,file) => n+file.size,0)/1e6;
    const meter = document.getElementById('media-meter');
    meter.value = Math.min(mb,meter.max);
    const heavy = mb > meter.max;
    const weight = document.getElementById('upload-weight');
    weight.classList.toggle('warning',heavy);
    weight.textContent = files.length ? mb.toFixed(2)+' MB · '+(heavy
      ? 'Above the 5 MB mobile target. Try a smaller file.' : 'Within the 5 MB mobile target.') : 'No new files selected.';
    document.getElementById('media-sizes').replaceChildren(...files.map(file => checkRow(file.name,
      file.size < 1e6 ? Math.ceil(file.size/1000)+' KB' : (file.size/1e6).toFixed(2)+' MB')));

    const luminance = id => window.dimensionProfileLayout.luminance(document.getElementById(id).value);
    let warnings = Number(heavy);
    function contrast(label, background, text, minimum) {
      const a = luminance(background), b = luminance(text);
      const ratio = (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
      const low = ratio < minimum;
      if (low) warnings++;
      return checkRow(label, ratio.toFixed(2)+':1'+(low ? ' · Aim for '+minimum+':1' : ''),low);
    }
    const rows = [contrast('Audio icon','audio-button-color','audio-button-text-color',3)];
    if (!document.getElementById('navigation-color').disabled)
      rows.unshift(contrast('Navigation','navigation-color','navigation-text-color',4.5));
    rows.push(contrast('AniList titles','anilist-title-background','anilist-title-color',4.5));
    document.getElementById('contrast-check').replaceChildren(...rows);
    document.getElementById('check-summary').textContent = warnings ? ' · '+warnings+(warnings===1?' warning':' warnings') : '';
  }
  form.addEventListener('input', event => {
    if (event.target.closest('#profile-layout-settings, .member-anilist-appearance')) checks();
  });
  document.getElementById('profile-checks').addEventListener('toggle',checks);
  pick.onclick = () => pick.setAttribute('aria-pressed', String(canvas.classList.toggle('picking')));
  const targets = [
    ['.member-badges','badge-showcase-enabled'], ['.member-avatar,.member-avatar-ring','avatar'],
    ['.member-profile-name','display-name'], ['.member-album,.member-now-playing,.member-music','show-music-album'],
    ['.member-featured-link','featured-link-enabled'], ['.member-social-links','social-settings'],
    ['.member-anilist','anilist-settings'], ['.member-profile-section,.member-comments','section-settings']
  ];
  canvas.addEventListener('click', event => {
    if (!canvas.classList.contains('picking')) return;
    event.preventDefault();
    event.stopPropagation();
    const id = targets.find(([selector]) => event.target.closest(selector))?.[1] || 'background-effect';
    pick.click();
    jump(document.getElementById(id));
  }, true);

  function syncView() {
    const id = location.hash.slice(1);
    showView(viewLinks.some(link => link.hash === location.hash) ? id : defaultView);
  }

  editorNav.addEventListener('click', event => {
    const link = event.target.closest('a[href^="#"]');
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.hash !== link.hash) history.pushState(null, '', link.hash);
    showView(link.hash.slice(1), true);
  });

  window.addEventListener('hashchange', syncView);
  syncView();

  // Reveal the first invalid field before the browser tries to focus it.
  let revealedInvalid = false;
  form.addEventListener('invalid', event => {
    if (revealedInvalid) return;
    const group = event.target.closest('.editor-group');
    if (!group) return;
    revealedInvalid = true;
    queueMicrotask(() => { revealedInvalid = false; });
    if (group.hidden) {
      history.replaceState(null, '', '#' + group.id);
      showView(group.id);
    }
    for (let parent = event.target.parentElement; parent !== group; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement) parent.open = true;
    }
  }, true);

  const toolbar = form.querySelector('.editor-toolbar');
  new ResizeObserver(() => {
    form.style.setProperty('--editor-toolbar-height', toolbar.offsetHeight + 'px');
  }).observe(toolbar);

  function glowControl(label, input) {
    const wrapper = document.createElement('label');
    wrapper.append(label, input);
    return wrapper;
  }

  const glowInputs = new Map(profileView.glowParts.map(({ key, label }) => {
    const group = document.createElement('fieldset');
    group.className = 'editor-glow-part';
    const legend = document.createElement('legend');
    legend.textContent = label;
    const color = document.createElement('input');
    color.type = 'color';
    color.setAttribute('aria-label', label + ' glow color');
    const intensity = document.createElement('input');
    intensity.type = 'range';
    color.id = 'glow-' + key + '-color';
    intensity.id = 'glow-' + key + '-intensity';
    intensity.min = 0;
    intensity.max = 100;
    intensity.setAttribute('aria-label', label + ' glow intensity');
    const value = document.createElement('span');
    value.className = 'editor-glow-value';
    const intensityField = glowControl('Intensity', intensity);
    intensityField.prepend(value);
    group.append(legend, glowControl('Color', color), intensityField);
    glowParts.append(group);
    return [key, { color, intensity, value }];
  }));

  function updateGlowValues() {
    for (const { intensity, value } of glowInputs.values()) {
      value.textContent = intensity.value === '0' ? 'Off' : intensity.value + '%';
      intensity.setAttribute('aria-valuetext', value.textContent);
    }
  }

  function loadGlows(profile) {
    for (const [key, setting] of Object.entries(profileView.glowSettings(profile))) {
      const controls = glowInputs.get(key);
      controls.color.value = setting.color;
      controls.intensity.value = setting.intensity;
    }
    updateGlowValues();
  }

  function readGlows() {
    return Object.fromEntries(Array.from(glowInputs, ([key, { color, intensity }]) =>
      [key, { color: color.value, intensity: intensity.valueAsNumber }]));
  }

  function updateFrameSettings() {
    frameOptions.hidden = frameStyle.value === 'none';
    frameWidthValue.value = frameWidth.value + ' px';
    frameWidth.setAttribute('aria-valuetext', frameWidth.value + ' pixels');
  }

  function readFrame() {
    return { style: frameStyle.value, color: frameColor.value, width: frameWidth.valueAsNumber };
  }

  function updateTypingSettings() {
    typingSettings.hidden = nameEffect.value !== 'typing';
    typingSpeedValue.value = typingSpeed.value + ' ms per character';
    typingSpeed.setAttribute('aria-valuetext', typingSpeed.value + ' milliseconds per character');
  }

  nameEffect.addEventListener('input', updateTypingSettings);
  typingSpeed.addEventListener('input', updateTypingSettings);
  document.getElementById('replay-typing').addEventListener('click', renderPreview);

  function readCursor() {
    return {
      hidden: hideCursor.checked,
      trail: cursorTrail.value, color: cursorColor.value,
      hotspot: cursorHotspot.value, image: state?.cursorImage || null
    };
  }

  function updateCursor() {
    const config = readCursor();
    cursorColor.disabled = config.trail === 'none';
    cursorImage.hidden = removeCursor.hidden = cursorHotspotRow.hidden = !config.image;
    if (config.image) {
      if (cursorImage.getAttribute('src') !== config.image) cursorImage.src = config.image;
    } else {
      cursorImage.removeAttribute('src');
    }
    previewCursor(config);
  }

  function loadCursor(value) {
    const config = cursor.settings(value);
    hideCursor.checked = config.hidden;
    cursorTrail.value = config.trail;
    cursorColor.value = config.color;
    cursorHotspot.value = config.hotspot;
    state.cursorImage = config.image;
    updateCursor();
  }

  cursorFile.addEventListener('change', () => {
    const file = cursorFile.files[0];
    const current = state;
    if (!current || !file) return;
    status.textContent = 'Preparing cursor…';
    const upload = cursor.resizeImage(file).then(image => {
      if (state !== current || current.cursorUpload !== upload) return false;
      current.cursorImage = image;
      status.textContent = 'Cursor ready. Save your draft or publish to keep it.';
      updateCursor();
      return true;
    }).catch(error => {
      if (state === current && current.cursorUpload === upload) status.textContent = error.message;
      return false;
    }).finally(() => {
      if (current.cursorUpload === upload) {
        current.cursorUpload = null;
        if (state === current) cursorFile.value = '';
      }
    });
    current.cursorUpload = upload;
  });

  removeCursor.addEventListener('click', () => {
    if (!state) return;
    state.cursorUpload = null;
    state.cursorImage = null;
    cursorFile.value = '';
    updateCursor();
    status.textContent = 'Cursor marked for removal. Save your draft or publish to apply it.';
  });

  let previewTrack;
  let previewTrackUrl;
  let previewTrackRequest = 0;

  function refreshPreviewRing() {
    previewVisualizer.attach(preview, {
      audioVisualizer: Boolean(previewTrack) && audioVisualizer.checked,
      visualizerStyle: visualizerStyle.value,
      visualizerSensitivity: visualizerSensitivity.value,
      visualizerColor: visualizerColor.value
    });
  }

  function updatePreviewMusicButton() {
    previewMusic.textContent = previewAudio.paused ? 'Play preview music' : 'Pause preview music';
  }

  async function setPreviewTrack(source) {
    if (source === previewTrack) return Boolean(previewAudio.getAttribute('src'));
    const request = ++previewTrackRequest;
    const current = state;
    previewTrack = source;
    previewAudio.pause();
    if (previewTrackUrl) URL.revokeObjectURL(previewTrackUrl);
    previewTrackUrl = null;
    previewAudio.removeAttribute('src');
    previewAudio.load();
    previewMusic.hidden = !source;
    previewMusic.disabled = true;
    refreshPreviewRing();
    updatePreviewMusicButton();
    if (!source) return;

    try {
      if (source instanceof File) {
        previewTrackUrl = URL.createObjectURL(source);
        previewAudio.src = previewTrackUrl;
      } else if (window.vortexMedia.managed(source)) {
        const {data}=await window.vortexMedia.download(current.client,'dimension-tracks',source);
        if (request !== previewTrackRequest || current !== state) return;
        previewTrackUrl=URL.createObjectURL(data);
        previewAudio.src=previewTrackUrl;
      } else {
        const { data, error } = await current.client.storage.from('dimension-tracks').createSignedUrl(source, 3600);
        if (request !== previewTrackRequest || current !== state) return;
        if (error || !data?.signedUrl) throw error || new Error('Missing preview URL.');
        previewAudio.src = data.signedUrl;
      }
      previewMusic.disabled = false;
      return true;
    } catch {
      if (request !== previewTrackRequest || current !== state) return;
      previewMusic.textContent = 'Music preview unavailable';
    }
  }

  function playPreviewMusic() {
    previewVisualizer.resume();
    return previewAudio.play().then(() => true, () => {
      status.textContent = 'Could not play that track in the preview.';
      return false;
    });
  }

  previewMusic.addEventListener('click', () => {
    if (!previewAudio.paused) {
      previewAudio.pause();
      return;
    }
    void playPreviewMusic();
  });
  previewAudio.addEventListener('playing', updatePreviewMusicButton);
  previewAudio.addEventListener('pause', updatePreviewMusicButton);
  previewAudio.addEventListener('error', () => {
    if (previewTrack) status.textContent = 'Could not play that track in the preview.';
  });

  let backgroundSelection;
  let savedBackground;
  let backgroundLoad;

  function clearBackgroundSelection(current) {
    if (!backgroundSelection) return;
    URL.revokeObjectURL(backgroundSelection.url);
    if (current && backgroundSelection.asset) {
      void backgrounds.discard(current.client, backgroundSelection.asset).catch(() => {});
    }
    backgroundSelection = undefined;
  }

  function clearSavedBackground() {
    backgroundLoad?.abort();
    if (savedBackground) URL.revokeObjectURL(savedBackground.url);
    savedBackground = undefined;
  }

  function updateEntryBackground() {
    const selected = openingAnimation.value === 'kon' && !state?.removeBackground
      ? backgroundSelection || savedBackground : null;
    showEntryBackground(selected?.url, selected?.type);
  }

  function updateBackgroundPicker() {
    checks();
    const asset = state?.profile?.draft?.background;
    const selected = state?.removeBackground ? null : backgroundSelection || savedBackground;
    showBackground(selected?.url, selected?.type);
    updateEntryBackground();
    const hasBackground = !state?.removeBackground && Boolean(backgroundSelection || asset);
    backgroundStatus.textContent = backgroundSelection?.file.name || (hasBackground ? 'Current background' : 'No background selected');
    backgroundAction.textContent = hasBackground ? 'Replace background' : 'Choose background';
    removeBackground.hidden = !hasBackground;
  }

  async function loadSavedBackground(current) {
    const asset = current.profile?.draft?.background;
    if (!asset) return;
    const controller = new AbortController();
    backgroundLoad = controller;
    try {
      const url = await backgrounds.load(current.client, asset, controller.signal);
      if (state !== current || controller.signal.aborted) {
        URL.revokeObjectURL(url);
        return;
      }
      savedBackground = { url, type: backgrounds.format(asset) };
      updateBackgroundPicker();
    } catch {
      if (state === current && !controller.signal.aborted && !backgroundSelection && !current.removeBackground) {
        backgroundStatus.textContent = 'Saved background preview unavailable';
      }
    }
  }

  backgroundInput.addEventListener('change', () => {
    if (!state || !backgroundInput.files.length) return;
    clearBackgroundSelection(state);
    const file = backgroundInput.files[0];
    try {
      backgrounds.checkFile(file);
      backgroundSelection = { file, url: URL.createObjectURL(file), type: file.type };
      state.removeBackground = false;
      status.textContent = '';
    } catch (error) {
      backgroundInput.value = '';
      status.textContent = error.message;
    }
    updateBackgroundPicker();
  });

  removeBackground.addEventListener('click', () => {
    if (!state) return;
    state.removeBackground = true;
    backgroundInput.value = '';
    clearBackgroundSelection(state);
    updateBackgroundPicker();
    status.textContent = 'Background marked for removal. Save your draft or publish when ready.';
  });

  function close() {
    conversion.textContent = '';
    download.hidden = true;
    snapshotRequest++;
    snapshots.open = false;
    snapshotList.replaceChildren();
    snapshotStatus.textContent = '';
    state?.history?.close();
    clearTimeout(anilistPreview);
    void setPreviewTrack(null);
    showEffects('none');
    clearBackgroundSelection(state);
    clearSavedBackground();
    state = null;
    form.inert = false;
    updateBackgroundPicker();
    window.dimensionSocialEditor.close();
    dirty.hidden = true;
    document.getElementById('inventory').replaceChildren();
    window.vortexRewards.clear();
    editor.hidden = true;
    preview.hidden = true;
    publicLink.hidden = true;
    unpublish.hidden = true;
    form.reset();
    album.load();
    extras.load();
    disconnectNowPlaying?.();
    albumPreview = null;
    selectedAlbumTrack = null;
    updateCursor();
    updateEntryPreview();
    sectionsEditor.load([]);
    username.readOnly = false;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    if (savedPhotoUrl) URL.revokeObjectURL(savedPhotoUrl);
    savedPhotoUrl = null;
    photoRequest++;
    updatePhotoPicker(null);
    updateTrackPicker();
  }

  const snapshotList = document.getElementById('snapshot-list');
  const snapshotStatus = document.getElementById('snapshot-status');
  const snapshotSave = document.getElementById('save-snapshot');
  const snapshots = snapshotSave.closest('details');
  let snapshotRequest = 0;
  async function versions(action, version) {
    if (!state || form.inert) return;
    const current = state;
    const args = {action};
    if (action === 'save') {
      args.title = prompt('Name this published version (up to 60 characters)')?.trim();
      if (!args.title) return;
    }
    if (version) {
      args.snapshot_id = version.id;
      if (action === 'restore') {
        if (!dirty.hidden || !document.getElementById('style-recovery').hidden || album.isChecking()) {
          snapshotStatus.textContent = 'Resolve unsaved edits and save your draft before restoring.';
          return;
        }
        if (!confirm('Replace your saved draft with “'+version.title+'” and revoke its private preview link? Your published page will stay unchanged.')) return;
        args.expected_draft = current.profile.draft;
      } else if (!confirm('Permanently remove snapshot “'+version.title+'”? Your draft and published page will stay unchanged.')) return;
    }
    const request = ++snapshotRequest;
    if (action !== 'list') form.inert = true;
    snapshotStatus.textContent = 'Working…';
    try {
      const {data,error} = await current.client.rpc('vortex_snapshots',args);
      if (state !== current || request !== snapshotRequest) return;
      if (error || !Array.isArray(data)) throw error || Error();
      if (action === 'restore') {
        location.reload();
        return;
      }
      snapshotList.replaceChildren(...data.map(item=>{
        const row = document.createElement('li');
        const title = document.createElement('strong');
        title.textContent = item.title;
        const controls = document.createElement('div');
        controls.className = 'profile-extra-actions';
        for (const [op,label] of [['restore','Restore to draft'],['remove','Remove']]) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = label;
          button.setAttribute('aria-label',label+' · '+item.title);
          button.onclick = () => void versions(op,item);
          controls.append(button);
        }
        row.append(title,' · '+new Date(item.saved).toLocaleString(),controls);
        return row;
      }));
      snapshotStatus.textContent = data.length ? data.length+' of 12 snapshots' : 'No snapshots yet.';
    } catch (error) {
      if (state === current && request === snapshotRequest)
        snapshotStatus.textContent = error?.code === '22023' ? error.message : 'Could not update snapshots. Reopen this panel to refresh.';
    } finally {
      if (action !== 'list' && state === current) form.inert = false;
    }
  }
  snapshots.addEventListener('toggle',()=>{ if (snapshots.open) void versions('list'); });
  snapshotSave.onclick = () => void versions('save');

  function updateLinks(profile) {
    snapshotSave.disabled = !profile?.published;
    username.readOnly = Boolean(profile);
    publicLink.hidden = !profile?.published;
    unpublish.hidden = !profile?.published;
    if (profile?.published) publicLink.href = '/' + profile.username;
    else publicLink.removeAttribute('href');
  }

  async function open(client, hasDiscord, profile, userId) {
    window.vortexCommunity.editor(client);
    const current = { client, profile: null, removeAvatar: false, removeTrack: false };
    state = current;
    try {
      const cosmetics = window.dimensionCosmetics;
      const access = Promise.resolve().then(() => {
        const query = client.rpc('dimension_my_locked_cosmetics');
        return query.abortSignal?.(AbortSignal.timeout(6500)) ?? query;
      }).then(result => result.error ? cosmetics.all : result.data, () => cosmetics.all);
      const [{ data, error }, locked] = await Promise.all([profile, access]);
      const unavailable = new Set(locked || []);
      if (error) throw error;
      if (state !== current) return;
      current.profile = data;
      current.badges = data?.badges;
      current.memberSince = data?.memberSince;
      extras.load(data?.draft.extras, current.badges, current.memberSince, client);
      if (data) {
        username.value = data.username;
        displayName.value = data.draft.name;
      }
      entryBackground.value = data?.draft.entryBackground || entryBackground.defaultValue;
      openingAnimation.value = data?.draft.openingAnimation || 'fade';
      audioVisualizer.checked = data?.draft.audioVisualizer !== false;
      nameEffect.value = data?.draft.nameEffect || 'none';
      if (!nameEffect.value) nameEffect.value = 'none';
      nameParticles.value = window.dimensionProfile.nameParticleStyle(data?.draft);
      anilist?.load(data?.draft);
      backgroundEffect.value = effects.normalize(data?.draft.backgroundEffect);
      typingSpeed.value = profileView.typingSpeed(data?.draft.typingSpeed);
      loadGlows(data?.draft);
      const frame = profileView.photoFrameSettings(data?.draft?.profileBorder);
      frameStyle.value = frame.style;
      frameColor.value = frame.color;
      frameWidth.value = frame.width;
      loadCursor(data?.draft.cursorSettings);
      layout.load(data?.draft);
      visualizerStyle.value = data?.draft.visualizerStyle || 'bars';
      if (!visualizerStyle.value) visualizerStyle.value = 'bars';
      visualizerSensitivity.value = data?.draft.visualizerSensitivity || 'balanced';
      if (!visualizerSensitivity.value) visualizerSensitivity.value = 'balanced';
      visualizerColor.value = data?.draft.visualizerColor || visualizerColor.defaultValue;
      if (!openingAnimation.value) openingAnimation.value = 'fade';
      applyLocks(unavailable);
      particleColors.load(data?.draft);
      updateTypingSettings();
      updateFrameSettings();
      updateCursor();
      showEffects(backgroundEffect.value);
      updateVisualizerControls();
      updateEntryPreview();
      sectionIconColor.value = data?.draft.sectionIconColor || sectionIconColor.defaultValue;
      sectionsEditor.load(window.dimensionProfile.profileSections(data?.draft), data?.draft.customLinks, client, data?.draft);
      updateLinks(data);
      album.load(data?.draft.musicAlbum);
      updateAlbum();
      status.textContent = locked === cosmetics.all ? 'Could not check cosmetic access. Reload to refresh it.' : '';
      editor.hidden = false;
      current.history = window.vortexHistory.start(form,userId, changed => {
        dirty.hidden = !changed && !current.otherEdits;
      });
      refreshRewards(current);
      refreshSavedPhoto(current);
      updateBackgroundPicker();
      void loadSavedBackground(current);
      window.dimensionSocialEditor.open(client, connections => {
        if (state !== current) return;
        current.connections = connections;
        renderPreview();
      }, hasDiscord);
    } catch {
      document.getElementById('status').textContent = 'Signed in, but the profile editor could not load. Ask the site owner to check the profile setup.';
    }
  }

  function readForm() {
    if (!form.reportValidity()) return null;
    const avatar = state.removeAvatar ? null : state.profile?.draft.avatar || null;
    const track = state.removeTrack ? null : state.profile?.draft.track || null;
    const sectionSettings = sectionsEditor.readForSave();
    return {
      name: displayName.value.trim(), avatar, track, ...sectionSettings, extras: extras.read(),
      entryBackground: entryBackground.value, openingAnimation: openingAnimation.value,
      nameEffect: nameEffect.value,
      nameParticles: nameParticles.value,
      ...anilist?.read(),
      nameParticleColors: particleColors.read(),
      backgroundEffect: backgroundEffect.value,
      glows: readGlows(),
      profileBorder: readFrame(),
      typingSpeed: typingSpeed.valueAsNumber,
      cursorSettings: readCursor(),
      profileLayout: layout.read(),
      ...layout.readColors(),
      visualizerStyle: visualizerStyle.value,
      visualizerSensitivity: visualizerSensitivity.value,
      visualizerColor: visualizerColor.value,
      audioVisualizer: audioVisualizer.checked,
      sectionIconColor: sectionIconColor.value
    };
  }

  function updateVisualizerControls() {
    visualizerStyle.disabled = visualizerSensitivity.disabled = visualizerColor.disabled = !audioVisualizer.checked;
  }
  audioVisualizer.addEventListener('change', updateVisualizerControls);

  function updateEntryPreview() {
    for (const animation of entryPreview.getAnimations()) animation.cancel();
    window.dimensionProfile.prepareEntrySurface(entryPreview, openingAnimation.value);
    updateEntryBackground();
    void window.dimensionProfile.setEntryAvatar(entryPreview, state?.removeAvatar ? null : previewUrl || savedPhotoUrl);
    entryPreview.hidden = false;
    window.dimensionProfile.setEntryColor(entryPreview, entryBackground.value);
    entryColorValue.value = entryBackground.value;
    entryBackground.disabled = openingAnimation.value === 'kon';
    resetEntryColor.disabled = entryBackground.disabled || entryBackground.value === entryBackground.defaultValue;
  }

  entryBackground.addEventListener('input', updateEntryPreview);
  openingAnimation.addEventListener('change', updateEntryPreview);
  previewOpening.addEventListener('click', () => {
    if (entryPreview.getAnimations().length || entryPreview.hasAttribute('data-entry-playing')) return;
    entryPreviewName.textContent = displayName.value.trim() || 'Your profile';
    entryPreview.hidden = false;
    window.dimensionProfile.revealEntry(entryPreview, openingAnimation.value);
  });
  resetEntryColor.addEventListener('click', () => {
    entryBackground.value = entryBackground.defaultValue;
    updateEntryPreview();
    entryBackground.focus();
  });

  function selectedPhoto() {
    const file = fileInput.files[0];
    if (file && (!Object.hasOwn(extensions, file.type) || file.size > 5000000 || file.size === 0)) {
      throw new Error('Choose a JPG, PNG, WebP, or GIF up to 5 MB.');
    }
    return file;
  }

  fileInput.addEventListener('change', () => {
    if (!state) return;
    if (fileInput.files.length) state.removeAvatar = false;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    try {
      const file = selectedPhoto();
      if (file) previewUrl = URL.createObjectURL(file);
    } catch (error) {
      status.textContent = error.message;
    }
    renderPreview();
  });

  const convert = document.getElementById('convert-track');
  const download = document.getElementById('download-track');
  download.onclick = () => {
    const file = trackInput.files[0];
    if (!file) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  };
  const conversion = document.getElementById('convert-status');
  convert.onchange = async () => {
    const file = convert.files[0];
    convert.value = '';
    if (!file || !state) return;
    const current = state;
    convert.disabled = trackInput.disabled = removeTrack.disabled = true;
    conversion.textContent = 'Converting to MP3…';
    download.disabled = true;
    try {
      const mp3 = await window.dimensionMusicUpload.convert(file);
      if (state !== current) return;
      const selection = new DataTransfer();
      selection.items.add(mp3);
      trackInput.files = selection.files;
      trackInput.dispatchEvent(new Event('input', { bubbles:true }));
      trackInput.dispatchEvent(new Event('change', { bubbles:true }));
      download.hidden = false;
      if (selectedAlbumTrack) void setPreviewTrack(mp3);
      conversion.textContent = selectedAlbumTrack
        ? 'MP3 ready to preview. Your album plays first on your profile. Download the MP3 to add it to the album.'
        : 'MP3 ready. Use Play preview music to listen.';
    } catch (error) {
      if (state === current) conversion.textContent = error.message;
    } finally {
      download.disabled = convert.disabled = trackInput.disabled = removeTrack.disabled = false;
    }
  };

  trackInput.addEventListener('change', () => {
    if (!state) return;
    download.hidden = true;
    if (trackInput.files.length) state.removeTrack = false;
    updateTrackPicker();
  });

  removeTrack.addEventListener('click', () => {
    if (!state) return;
    state.removeTrack = true;
    trackInput.value = '';
    updateTrackPicker();
    status.textContent = 'Track marked for removal. Save your draft or publish when ready.';
  });

  removePhoto.addEventListener('click', () => {
    if (!state) return;
    state.removeAvatar = true;
    fileInput.value = '';
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    renderPreview();
    status.textContent = 'Photo marked for removal. Save your draft or publish when ready.';
  });

  function updatePhotoPicker(url) {
    const selected = fileInput.files[0];
    const saved = state?.profile?.draft.avatar;
    const hasPhoto = !state?.removeAvatar && Boolean(selected || saved);
    photoThumbnail.hidden = !url;
    if (!url) photoThumbnail.removeAttribute('src');
    else if (photoThumbnail.getAttribute('src') !== url) photoThumbnail.src = url;
    const label = selected?.name || (hasPhoto ? 'Current photo' : 'No photo selected');
    if (photoStatus.textContent !== label) photoStatus.textContent = label;
    photoAction.textContent = hasPhoto ? 'Replace photo' : 'Choose photo';
    removePhoto.hidden = !hasPhoto;
  }

  function updateTrackPicker() {
    if (!convert.disabled) conversion.textContent = '';
    checks();
    const selected = trackInput.files[0];
    if (!selected) download.hidden = true;
    const hasTrack = !state?.removeTrack && Boolean(selected || state?.profile?.draft.track);
    trackStatus.textContent = selected?.name || (hasTrack ? 'MP3 uploaded' : 'No track selected');
    trackAction.textContent = hasTrack ? 'Replace MP3' : 'Choose MP3';
    removeTrack.hidden = !hasTrack;
    void setPreviewTrack(selectedAlbumTrack || (hasTrack ? selected || state.profile.draft.track : null));
  }

  function updateAlbum() {
    if (!state) return;
    const client = state.client;
    const songs = album.songs();
    const selected = Math.max(0, songs.findIndex(song => song.track === selectedAlbumTrack));
    selectedAlbumTrack = songs[selected]?.track;
    albumPreview = musicAlbum.render(songs, async cover => {
      if (cover instanceof File) return cover;
      const { data } = await window.vortexMedia.download(client,'dimension-avatars',cover);
      return data;
    }, async song => {
      selectedAlbumTrack = song.track;
      if (!await setPreviewTrack(song.track)) return false;
      return playPreviewMusic();
    }, { selected, appearance: album.appearance() });
    updateTrackPicker();
    renderPreview();
  }

  function renderPreview() {
    if (!state) return;
    checks();
    const avatarUrl = state.removeAvatar ? null : previewUrl || savedPhotoUrl;
    updatePhotoPicker(avatarUrl);
    void window.dimensionProfile.setEntryAvatar(entryPreview, avatarUrl);
    window.dimensionProfile.render(preview, {
      name: displayName.value.trim() || 'Your display name',
      nameEffect: nameEffect.value,
      nameParticles: nameParticles.value,
      ...anilist?.read(),
      nameParticleColors: particleColors.read(),
      glows: readGlows(),
      profileBorder: readFrame(),
      typingSpeed: typingSpeed.valueAsNumber,
      profileLayout: layout.read(),
      connections: state.connections,
      badges: state.badges,
      achievementPins: state.pins,
      memberSince: state.memberSince,
      extras: extras.read(),
      ...sectionsEditor.read(),
      sectionIconColor: sectionIconColor.value
    }, avatarUrl, sectionsEditor.loadPhoto, true);
    const header = preview.querySelector('.member-profile-header');
    if (albumPreview) header?.append(albumPreview);
    disconnectNowPlaying?.();
    disconnectNowPlaying = extras.read().showNowPlaying && header
      ? window.dimensionMusicPlayer.nowPlaying(header, previewAudio, albumPreview, album.songs(), playPreviewMusic)
      : null;
    refreshPreviewRing();
  }

  async function refreshSavedPhoto(current) {
    const request = ++photoRequest;
    if (savedPhotoUrl) URL.revokeObjectURL(savedPhotoUrl);
    savedPhotoUrl = null;
    renderPreview();
    const url = await window.dimensionProfile.loadAvatar(current.client, current.profile?.draft.avatar).catch(() => null);
    if (state !== current || request !== photoRequest) {
      if (url) URL.revokeObjectURL(url);
      return;
    }
    savedPhotoUrl = url;
    renderPreview();
  }

  form.addEventListener('input', event => {
    if (event.target.closest('#music-album-settings, #profile-extras, .member-now-playing')) return;
    if (event.target.id === 'anilist-note') {
      window.dimensionAniList.applyNote(preview.querySelector('.member-anilist'), event.target.value);
      return;
    }
    if (event.target.closest('.member-anilist-appearance')) {
      const { anilistAppearance, anilistTitleColors } = anilist.read();
      window.dimensionAniList.applyAppearance(preview.querySelector('.member-anilist'), anilistAppearance, anilistTitleColors);
      return;
    }
    if (['anilistUsername', 'anilistCustomList'].includes(event.target.name)) {
      clearTimeout(anilistPreview);
      anilistPreview = setTimeout(renderPreview, 400);
      return;
    }
    if (event.target === particleColors.input) {
      profileView.applyNameParticleColor(preview, nameParticles.value, { nameParticleColors: particleColors.read() });
      return;
    }
    if (event.target === backgroundEffect) {
      showEffects(backgroundEffect.value);
      return;
    }
    if ([audioVisualizer, visualizerStyle, visualizerSensitivity, visualizerColor].includes(event.target)) {
      refreshPreviewRing();
      if (!previewAudio.paused) previewVisualizer.resume();
    } else if (cursorPanel.contains(event.target)) {
      if (event.target !== cursorFile) updateCursor();
    } else if (glowParts.contains(event.target)) {
      updateGlowValues();
      profileView.applyGlows(preview, { glows: readGlows() });
    } else if (frameFields.contains(event.target)) {
      updateFrameSettings();
      const header = preview.querySelector('.member-profile-header');
      if (header) profileView.applyPhotoFrame(header, readFrame());
    } else if (event.target !== fileInput) renderPreview();
  });

  async function save(action) {
    if (!state || form.inert) return;
    if (convert.disabled) {
      status.textContent = 'Wait for MP3 conversion to finish before saving.';
      return;
    }
    if (action !== 'unpublish' && album.isChecking()) {
      status.textContent = 'Wait for the album files to finish checking before saving.';
      return;
    }
    const current = state;
    let uploaded = null;
    let uploadedTrack = null;
    const uploadedSectionPhotos = [];
    const uploadedAlbum = { tracks: [], covers: [] };
    try {
      if (action !== 'unpublish' && current.cursorUpload) {
        form.inert = true;
        const ready = await current.cursorUpload;
        form.inert = false;
        if (!ready || state !== current) return;
      }
      const details = action === 'unpublish' ? null : readForm();
      if (!details && action !== 'unpublish') return;
      form.inert = true;
      status.textContent = 'Saving…';
      const file = details && selectedPhoto();
      const track = details && trackInput.files[0];
      if (track) await window.dimensionMusicUpload.checkFile(track);
      if (file) {
        uploaded = await window.vortexMedia.upload(current.client,'avatar',file);
        details.avatar = uploaded;
      }

      if (track) {
        uploadedTrack = await window.dimensionMusicUpload.upload(current.client, track, percent => {
          status.textContent = 'Uploading music… ' + percent + '%';
        });
        details.track = uploadedTrack;
      }

      if (details && current.removeBackground) details.background = null;
      if (details && backgroundSelection) {
        const selection = backgroundSelection;
        selection.asset ||= await backgrounds.upload(current.client, selection.file, percent => {
          status.textContent = percent === 100 ? 'Finishing background upload…' : 'Uploading background… ' + percent + '%';
        });
        details.background = selection.asset;
      }

      if (details) {
        if (album.hasSettings()) {
          details.musicAlbum = await album.upload(current.client, uploadedAlbum,
            (title, percent) => { status.textContent = 'Uploading ' + title + '… ' + percent + '%'; });
        }
        await sectionsEditor.uploadPhotos(current.client, null, details.sections, uploadedSectionPhotos);
      }
      const abandonedAlbumSongs = [...(current.profile?.draft.musicAlbum?.tracks || [])];
      const previousSectionPhotos = sectionsEditor.photoPaths(current.profile?.draft?.sections);
      if (current.profile?.published && action !== 'draft') {
        const { data: publicProfile } = await Promise.resolve(current.client.rpc('dimension_public_profile', {
          profile_username: current.profile.username
        })).catch(() => ({}));
        previousSectionPhotos.push(...sectionsEditor.photoPaths(publicProfile?.sections));
        abandonedAlbumSongs.push(...(publicProfile?.musicAlbum?.tracks || []));
      }

      const { data, error } = await current.client.rpc('dimension_save_profile', {
        profile_username: username.value.trim(),
        details,
        action
      });
      if (error) {
        const message = error.code === '23505' ? 'That username is already taken.'
          : error.code === '23514' ? 'That username is reserved. Choose another.'
          : error.code === '22023' || error.code === '42501' ? error.message
          : 'Could not save the profile. Try again.';
        throw new Error(message);
      }

      const abandonedPhotos = new Set([current.profile?.draft.avatar, current.profile?.publicAvatar]);
      const abandonedTracks = new Set([current.profile?.draft.track, current.profile?.publicTrack,
        ...abandonedAlbumSongs.map(song => song.track)]);
      for (const { cover } of abandonedAlbumSongs) abandonedPhotos.add(cover);
      const abandonedBackgrounds = new Set([current.profile?.draft?.background, current.profile?.publicBackground]);
      current.profile = data;
      const savedSectionPhotos = new Set(sectionsEditor.photoPaths(data?.draft?.sections));
      sectionsEditor.discardPhotos(current.client, previousSectionPhotos.filter(path => !savedSectionPhotos.has(path)));
      uploadedSectionPhotos.length = 0;
      uploaded = null;
      uploadedTrack = null;
      uploadedAlbum.tracks.length = uploadedAlbum.covers.length = 0;
      if (state !== current) return;
      if (action !== 'unpublish') {
        dirty.hidden = true;
        current.otherEdits = false;
        current.history?.saved();
        sectionsEditor.commitPhotos(details.sections);
        if (backgroundSelection || current.removeBackground) {
          clearSavedBackground();
          savedBackground = backgroundSelection;
          backgroundSelection = undefined;
          current.removeBackground = false;
          backgroundInput.value = '';
          updateBackgroundPicker();
        }
        current.removeAvatar = false;
        fileInput.value = '';
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = null;
        refreshSavedPhoto(current);
        current.removeTrack = false;
        trackInput.value = '';
        album.load(data?.draft.musicAlbum);
        updateAlbum();
      }
      if (data) username.value = data.username;
      updateLinks(data);
      extras.clearComparison();
      status.textContent = action === 'publish' ? 'Your profile is published.'
        : action === 'unpublish' ? 'Profile unpublished.' : 'Draft saved.';
      refreshRewards(current);
      abandonedPhotos.delete(undefined);
      abandonedPhotos.delete(null);
      abandonedPhotos.delete(data?.draft.avatar);
      abandonedPhotos.delete(data?.publicAvatar);
      for (const song of data?.draft.musicAlbum?.tracks || []) {
        abandonedPhotos.delete(song.cover);
        abandonedTracks.delete(song.track);
      }
      if (abandonedPhotos.size) void window.vortexMedia.discard(current.client,[...abandonedPhotos]).catch(() => {});
      for (const path of abandonedTracks) {
        if (path && path !== data?.draft.track && path !== data?.publicTrack) void window.vortexMedia.discard(current.client,[path]).catch(() => {});
      }
      for (const asset of abandonedBackgrounds) {
        if (asset && asset !== data?.draft?.background && asset !== data?.publicBackground) {
          void backgrounds.discard(current.client, asset).catch(() => {});
        }
      }
    } catch (error) {
      sectionsEditor.discardPhotos(current.client, uploadedSectionPhotos);
      if (uploaded) void window.vortexMedia.discard(current.client,[uploaded]).catch(() => {});
      if (uploadedTrack) void window.vortexMedia.discard(current.client,[uploadedTrack]).catch(() => {});
      if (uploadedAlbum.tracks.length) void window.vortexMedia.discard(current.client,uploadedAlbum.tracks).catch(() => {});
      if (uploadedAlbum.covers.length) void window.vortexMedia.discard(current.client,uploadedAlbum.covers).catch(() => {});
      if (state === current) status.textContent = error.message;
    } finally {
      form.inert = false;
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    void save(event.submitter?.value === 'publish' ? 'publish' : 'draft');
  });
  unpublish.addEventListener('click', () => { void save('unpublish'); });
  window.dimensionEditor = { open, close };
})();

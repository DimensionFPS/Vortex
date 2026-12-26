(() => {
  const liteEffects = navigator.connection?.saveData === true
    || (navigator.deviceMemory > 0 && navigator.deviceMemory <= 4)
    || (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4);
  const observedNames = new WeakMap();
  const particleObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    for (const entry of entries) entry.target.toggleAttribute('data-particles-paused', !entry.isIntersecting);
  }) : null;

  function syncEffectsVisibility() {
    document.documentElement.classList.toggle('member-effects-paused', document.hidden);
  }
  document.addEventListener('visibilitychange', syncEffectsVisibility);
  syncEffectsVisibility();

  function watchParticles(container, title) {
    if (!particleObserver) return;
    const previous = observedNames.get(container);
    if (previous) particleObserver.unobserve(previous);
    if (title.hasAttribute('data-particles')) {
      title.setAttribute('data-particles-paused', '');
      observedNames.set(container, title);
      particleObserver.observe(title);
    } else {
      observedNames.delete(container);
    }
  }

  function setEntryColor(element, value) {
    const color = typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : '#100a1c';
    const channels = [1, 3, 5].map(index => {
      const channel = parseInt(color.slice(index, index + 2), 16) / 255;
      return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
    });
    const luminance = channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
    element.style.setProperty('--entry-color', color);
    element.style.setProperty('--entry-text', luminance >= .179 ? '#000' : '#fff');
  }

  const entryPlayback = new WeakMap();
  const konSounds = new WeakMap();

  function prepareEntrySurface(element, preset) {
    entryPlayback.get(element)?.abort();
    const kon = preset === 'kon';
    element.toggleAttribute('data-entry-kon', kon);
    const stage = element.querySelector('.member-kon-stage');
    if (kon && !stage) {
      const art = document.createElement('span');
      art.className = 'member-kon-stage';
      art.setAttribute('aria-hidden', 'true');
      const photo = new Image();
      photo.className = 'member-kon-photo';
      photo.alt = '';
      photo.hidden = true;
      const hand = new Image(640, 360);
      hand.className = 'member-kon-hand';
      hand.alt = '';
      hand.addEventListener('load', () => {
        if (art.parentElement === element) element.setAttribute('data-entry-art-ready', '');
      }, { once: true });
      hand.addEventListener('error', () => {
        if (art.parentElement === element) element.setAttribute('data-entry-art-failed', '');
      }, { once: true });
      art.append(photo, hand);
      element.append(art);
      hand.src = '/members/kon/hand-cutout.webp';
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const audio = new Audio();
        audio.preload = 'auto';
        audio.src = '/members/kon/entrance.mp3';
        konSounds.set(element, audio);
      }
    } else if (!kon) {
      konSounds.delete(element);
      stage?.remove();
      element.removeAttribute('data-entry-art-ready');
      element.removeAttribute('data-entry-art-failed');
    }
    if (element instanceof HTMLButtonElement) {
      if (preset === 'kon') element.setAttribute('aria-label', 'Summon Kon and enter profile');
      else element.removeAttribute('aria-label');
    }
  }

  async function setEntryAvatar(element, url) {
    const photo = element?.querySelector('.member-kon-photo');
    if (!photo || photo.getAttribute('src') === url) return;

    photo.hidden = true;
    if (!url) {
      photo.removeAttribute('src');
      return;
    }

    photo.src = url;
    try {
      await photo.decode();
      if (photo.getAttribute('src') === url) photo.hidden = false;
    } catch {
      // Keep the hand visible if there is no usable photo.
    }
  }

  function animateEntryExit(element, keyframes, duration) {
    const animation = element.animate(keyframes, {
      duration, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards'
    });
    return animation.finished.then(() => {
      element.hidden = true;
      animation.cancel();
    }, () => {});
  }

  function playKon(element, onReveal, motion) {
    const controller = new AbortController();
    entryPlayback.set(element, controller);
    element.setAttribute('data-entry-playing', '');
    const { signal } = controller;
    const stage = element.querySelector('.member-kon-stage');
    const photoPath = [[45,45], [46,44], [47,44], [48,45], [48,46], [49,46], [51,46], [57,48]];
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    canvas.className = 'member-entry-clip';
    canvas.setAttribute('aria-hidden', 'true');
    const graphics = canvas.getContext('2d');
    const atlas = new Image();
    // Trim scene fragments left between the fingers and in front of the jaws.
    const firstGap = 'M 110 174 Q 158 141 193 107 Q 222 79 234 56 Q 241 52 263 64 L 276 106 L 152 173 Q 139 176 124 178 Z';
    const sceneFragments = new Map([
      [0, firstGap],
      [1, firstGap],
      [2, 'M 66 189 Q 138 141 180 90 Q 191 74 206 52 Q 217 44 241 42 L 186 152 L 98 210 Z M 106 215 Q 166 248 253 274 Q 276 288 300 296 L 222 280 L 127 237 Z'],
      [6, 'M 243 158 L 299 160 Q 324 181 344 206 Q 365 237 371 277 Q 375 325 385 360 L 240 360 Z']
    ].map(([index, outline]) => [index, new Path2D(outline)]));
    // Milliseconds from the voice clip start. Kon enters at 1135 ms and bites at 1410 ms.
    const firstFrameAt = 760;
    const frameEnds = [880, 965, 1045, 1135, 1190, 1260, 1330, 1410, 1500, 1740];
    const lastIndex = frameEnds.length - 1;
    const duration = frameEnds[lastIndex];
    let frameRequest;
    let lastFrame = -1;
    const clickedAt = performance.now();
    let started = clickedAt;
    const sound = konSounds.get(element);
    let exit;
    let revealed = false;
    const timeout = setTimeout(finish, duration + 800);

    function reveal() {
      if (revealed) return;
      revealed = true;
      onReveal();
    }

    function finish() {
      if (signal.aborted) return;
      element.hidden = true;
      controller.abort();
      reveal();
    }

    function startExit() {
      if (exit) return;
      element.setAttribute('data-entry-revealing', '');
      reveal();
      exit = element.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 420,
        easing: 'cubic-bezier(.4, 0, .2, 1)',
        fill: 'forwards'
      });
      void exit.finished.then(finish, () => {});
    }

    function draw(now) {
      if (signal.aborted) return;
      const elapsed = now - started;
      if (elapsed < firstFrameAt) {
        frameRequest = requestAnimationFrame(draw);
        return;
      }
      // Show the last bite frame even if a slow display skips ahead.
      if (elapsed >= duration && lastFrame === lastIndex) return;
      const nextFrame = frameEnds.findIndex(end => elapsed < end);
      const index = nextFrame === -1 ? lastIndex : nextFrame;
      if (index !== lastFrame) {
        graphics.clearRect(0, 0, canvas.width, canvas.height);
        graphics.drawImage(atlas, index % 4 * canvas.width, Math.floor(index / 4) * canvas.height,
          canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
        const fragment = sceneFragments.get(index);
        if (fragment) {
          graphics.save();
          graphics.globalCompositeOperation = 'destination-out';
          graphics.fill(fragment);
          graphics.restore();
        }
        const point = photoPath[index];
        if (point) {
          stage.style.setProperty('--kon-photo-x', point[0] + '%');
          stage.style.setProperty('--kon-photo-y', point[1] + '%');
        }
        stage.toggleAttribute('data-photo-swallowed', !point);
        element.setAttribute('data-entry-frame', '');
        lastFrame = index;
        if (!point) startExit();
      }
      frameRequest = requestAnimationFrame(draw);
    }

    signal.addEventListener('abort', () => {
      clearTimeout(timeout);
      cancelAnimationFrame(frameRequest);
      sound?.pause();
      exit?.cancel();
      canvas.remove();
      stage.style.removeProperty('--kon-photo-x');
      stage.style.removeProperty('--kon-photo-y');
      stage.removeAttribute('data-photo-swallowed');
      element.removeAttribute('data-entry-playing');
      element.removeAttribute('data-entry-revealing');
      element.removeAttribute('data-entry-frame');
      entryPlayback.delete(element);
    }, { once: true });
    if (!graphics) {
      finish();
      return;
    }

    if (sound) {
      sound.currentTime = 0;
      // Keep slow or blocked audio from playing after the entrance has moved on.
      void sound.play().then(() => {
        const now = performance.now();
        if (signal.aborted) return;
        if (now - clickedAt > 240) {
          sound.pause();
          return;
        }
        started = now - sound.currentTime * 1000;
      }, () => {});
    }

    atlas.addEventListener('load', () => {
      stage.append(canvas);
      frameRequest = requestAnimationFrame(draw);
    }, { signal, once: true });
    atlas.addEventListener('error', finish, { signal, once: true });
    motion.addEventListener('change', () => { if (motion.matches) finish(); }, { signal });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') finish(); }, { signal });
    atlas.src = '/members/kon/summon-cutout.webp';
  }

  function revealEntry(element, preset, onReveal = () => {}) {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    if (preset === 'kon' && !motion.matches && element.hasAttribute('data-entry-art-ready')) {
      playKon(element, onReveal, motion);
      return;
    }
    onReveal();
    if (preset === 'none' || preset === 'kon' || motion.matches) {
      element.hidden = true;
      return;
    }

    const exits = {
      zoom: { opacity: 0, transform: 'scale(1.18)' },
      slide: { opacity: 0, transform: 'translateY(-100%)' },
      'slide-down': { opacity: 0, transform: 'translateY(100%)' },
      'slide-left': { opacity: 0, transform: 'translateX(-100%)' },
      curtain: { clipPath: 'inset(0 50% 0 50%)' },
      iris: { clipPath: 'circle(0% at 50% 50%)' }
    };
    const keyframes = preset === 'curtain' ? [{ clipPath: 'inset(0 0 0 0)' }, exits.curtain]
      : preset === 'iris' ? [{ clipPath: 'circle(75% at 50% 50%)' }, exits.iris]
      : [{ opacity: 1, transform: 'none' }, Object.hasOwn(exits, preset) ? exits[preset] : { opacity: 0 }];
    void animateEntryExit(element, keyframes, 600);
  }

  function sectionUrl(value) {
    if (typeof value !== 'string' || !/^https:\/\/[^/]/.test(value) || /[\s\\\u0000-\u001f\u007f]/.test(value)) return null;
    try {
      const url = new URL(value);
      const hostname = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
      return hostname.test(url.hostname) && !url.username && !url.password && url.href.length <= 350 ? url.href : null;
    } catch {
      return null;
    }
  }

  function appendCustomLinks(links, customLinks, socialRow = false) {
    if (!Array.isArray(customLinks)) return;
    for (const link of customLinks) {
      const destination = sectionUrl(link?.url);
      if (!destination) continue;
      const { hostname, pathname } = new URL(destination);
      const item = document.createElement('li');
      const anchor = document.createElement('a');
      anchor.setAttribute('aria-label', hostname + (pathname === '/' ? '' : pathname));
      anchor.href = destination;
      anchor.dataset.statsUrl = link.url;
      anchor.target = '_blank';
      anchor.rel = 'ugc noopener noreferrer';

      if (socialRow) {
        anchor.append(window.dimensionSocialIcons.linkIcon(hostname));
        item.append(anchor);
        links.append(item);
        continue;
      }

      const initial = document.createElement('span');
      initial.setAttribute('aria-hidden', 'true');
      initial.textContent = hostname.replace(/^www[.]/, '').charAt(0).toUpperCase();
      const favicon = new Image(18, 18);
      favicon.alt = '';
      favicon.loading = 'lazy';
      favicon.decoding = 'async';
      favicon.referrerPolicy = 'no-referrer';
      favicon.addEventListener('load', () => {
        favicon.classList.add('loaded');
        initial.hidden = true;
      }, { once: true });
      favicon.addEventListener('error', () => favicon.remove(), { once: true });
      favicon.src = 'https://icons.duckduckgo.com/ip3/' + encodeURIComponent(hostname) + '.ico';
      anchor.append(initial, favicon);
      item.append(anchor);
      links.append(item);
    }
  }

  const sectionFonts = [
    ['system', 'System'], ['rounded', 'Rounded'], ['serif', 'Serif'], ['mono', 'Monospace']
  ];
  const sectionRanges = [
    { name: 'opacity', label: 'Panel opacity', min: 0, max: 100, initial: 65, unit: '%' },
    { name: 'width', label: 'Panel width', min: 50, max: 100, initial: 100, unit: '%' },
    { name: 'blur', label: 'Background blur', min: 0, max: 24, initial: 12, unit: 'px' }
  ];

  function sectionColor(value) {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null;
  }

  function sectionAppearance(value) {
    const appearance = {};
    for (const { name, min, max, initial } of sectionRanges) {
      const setting = value?.[name];
      appearance[name] = Number.isInteger(setting) && setting >= min && setting <= max ? setting : initial;
    }
    appearance.font = sectionFonts.some(([id]) => id === value?.font) ? value.font : 'system';
    appearance.color = sectionColor(value?.color) || '#181023';
    appearance.textColor = sectionColor(value?.textColor);
    return appearance;
  }

  function profileSections(profile) {
    const sections = Array.isArray(profile?.sections) ? profile.sections : [];
    if (typeof profile?.bio !== 'string' || !profile.bio.trim() || sections.some(section => section?.kind === 'about')) return sections;
    return [{ title: 'About me', body: profile.bio, kind: 'about', links: [] }, ...sections];
  }

  const builtInSections = { anilist: 'AniList', comments: 'Comments' };

  function sectionOrder(value, sectionCount) {
    const order = [];
    let remaining = sectionCount;
    if (Array.isArray(value)) {
      for (const key of value) {
        if (key === 'section' && remaining > 0) {
          order.push(key);
          remaining--;
        } else if (Object.hasOwn(builtInSections, key) && !order.includes(key)) {
          order.push(key);
        }
      }
    }
    order.push(...Array(remaining).fill('section'));
    order.push(...Object.keys(builtInSections).filter(key => !order.includes(key)));
    return order;
  }

  const sectionPhotoPlacements = [
    ['inside', 'Inside panel'], ['above', 'Above panel'], ['below', 'Below panel'],
    ['left', 'Left of panel'], ['right', 'Right of panel']
  ];
  const sectionPhotoSizes = { min: 15, max: 90, default: 55 };

  function sectionPhotoLayout(value) {
    const { min, max } = sectionPhotoSizes;
    const size = Number.isInteger(value?.size) && value.size >= min && value.size <= max
      ? value.size : sectionPhotoSizes.default;
    const placement = sectionPhotoPlacements.some(([key]) => key === value?.placement) ? value.placement : 'inside';
    return { size, placement };
  }

  function sectionPhotoPosition(element, { x, y, size }) {
    element.style.setProperty('--photo-x', x + '%');
    element.style.setProperty('--photo-y', y + '%');
    element.style.setProperty('--photo-size', size + '%');
  }

  function renderSection(section, loadSectionPhoto) {
    if (typeof section?.title !== 'string' || !section.title.trim()) return null;
    const content = document.createElement('section');
    content.className = 'member-profile-section';
    const appearance = sectionAppearance(section.appearance);
    content.dataset.font = appearance.font;
    if (section.kind === 'about') content.dataset.sectionKind = 'about';
    content.style.setProperty('--section-color', appearance.color);
    if (appearance.textColor) content.style.setProperty('--section-text-color', appearance.textColor);
    content.style.setProperty('--section-opacity', appearance.opacity + '%');
    content.style.setProperty('--section-width', appearance.width + '%');
    content.style.setProperty('--section-blur', appearance.blur + 'px');
    const panel = document.createElement('div');
    panel.className = 'member-section-panel';
    const heading = document.createElement('h2');
    heading.textContent = section.title;
    content.append(heading);

    const photo = section.photo;
    const { size, placement } = sectionPhotoLayout(photo);
    let outsidePhoto;
    if (typeof photo?.path === 'string' && photo.path && loadSectionPhoto && [photo.x, photo.y].every(value => Number.isInteger(value) && value >= 0 && value <= 100)) {
      const stage = document.createElement('div');
      stage.className = 'member-section-photo-stage';
      const image = new Image();
      image.className = 'member-section-photo-placement';
      image.alt = typeof photo.alt === 'string' ? photo.alt : '';
      image.decoding = 'async';
      sectionPhotoPosition(image, { ...photo, size });
      stage.append(image);
      if (placement === 'inside') panel.append(stage);
      else outsidePhoto = stage;
      function load() {
        void Promise.resolve(loadSectionPhoto(photo.path)).then(url => {
          if (!url) { stage.remove(); return; }
          image.addEventListener('error', () => stage.remove(), { once: true });
          image.src = url;
        }).catch(() => stage.remove());
      }
      if (document.body.classList.contains('member-public-page') && 'IntersectionObserver' in window) {
        const observer = new IntersectionObserver(([entry]) => {
          if (!entry.isIntersecting) return;
          observer.disconnect();
          load();
        }, { rootMargin: '240px' });
        observer.observe(stage);
      } else load();
    }

    if (typeof section.body === 'string' && section.body.trim()) {
      const body = document.createElement('p');
      body.textContent = section.body;
      panel.append(body);
    }

    const links = document.createElement('ul');
    links.className = 'member-links member-section-links';
    appendCustomLinks(links, section.links);
    if (links.childElementCount) panel.append(links);
    if (outsidePhoto) {
      const frame = document.createElement('div');
      frame.className = 'member-section-photo-layout';
      content.dataset.photoPlacement = placement;
      frame.append(outsidePhoto);
      if (panel.childElementCount) {
        if (placement === 'right' || placement === 'below') frame.prepend(panel);
        else frame.append(panel);
      }
      content.append(frame);
    } else {
      if (!panel.childElementCount) return null;
      content.append(panel);
    }
    return content;
  }

  function createAvatar(url) {
    const avatar = new Image(104, 104);
    avatar.className = 'member-avatar';
    avatar.alt = '';
    avatar.decoding = 'async';
    avatar.src = url;
    return avatar;
  }

  const floatingNameParticles = [
    ['snowflakes', 'Snowflakes'], ['petals', 'Petals'], ['bubbles', 'Bubbles'],
    ['fireflies', 'Fireflies'], ['comets', 'Comets']
  ];
  const nameParticleOptions = [
    ['none', 'None'], ['sparkles', 'Sparkles'], ['embers', 'Embers'],
    ['dots', 'Dots'], ['hearts', 'Hearts'], ...floatingNameParticles
  ];

  function nameParticleStyle(profile) {
    const style = profile?.nameParticles ?? (profile?.nameEffect === 'particles' ? 'dots' : 'none');
    return nameParticleOptions.some(([value]) => value === style) ? style : 'none';
  }

  const particleColors = {
    sparkles: '#dec0ff', embers: '#ff3d77', dots: '#a8dfff', hearts: '#ffa5cf',
    snowflakes: '#d8f4ff', petals: '#ffa9c2', bubbles: '#9deaff', fireflies: '#d5ff85',
    comets: '#b8b2ff'
  };

  function applyNameParticleColor(container, style, profile) {
    const custom = sectionColor(profile.nameParticleColors?.[style])
      || (style === 'embers' && sectionColor(profile.emberColor));
    container.style.setProperty('--name-particle-color', custom || particleColors[style] || particleColors.sparkles);
  }

  function nameParticleColorEditor(container, select) {
    const panel = document.createElement('div');
    const label = document.createElement('label');
    label.htmlFor = 'name-particle-color';
    label.textContent = 'Particle color';
    const controls = document.createElement('div');
    controls.className = 'editor-color-row member-particle-color-row';
    const input = document.createElement('input');
    input.type = 'color';
    input.id = label.htmlFor;
    const palette = document.createElement('datalist');
    palette.id = 'name-particle-palette';
    input.setAttribute('list', palette.id);
    for (const [name, color] of [['Rose', '#ff3d77'], ['Amber', '#ff9248'], ['Mint', '#70f3b2'],
      ['Ice blue', '#49caff'], ['Violet', '#b792ff']]) palette.append(new Option(name, color));
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.textContent = 'Reset particle color';
    controls.append(input, reset);
    panel.append(label, controls, palette);
    container.append(panel);

    let colors = {};
    function update() {
      const fallback = particleColors[select.value];
      panel.hidden = !fallback;
      if (!fallback) return;
      input.value = colors[select.value] || fallback;
      reset.disabled = input.value === fallback;
    }

    select.addEventListener('input', update);
    input.addEventListener('input', () => {
      if (!Object.hasOwn(particleColors, select.value)) return;
      colors[select.value] = input.value;
      reset.disabled = input.value === particleColors[select.value];
    });
    reset.addEventListener('click', () => {
      input.value = particleColors[select.value];
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    });
    update();

    return {
      input,
      load(profile) {
        colors = {};
        for (const key of Object.keys(particleColors)) {
          const color = sectionColor(profile?.nameParticleColors?.[key])
            || (key === 'embers' && sectionColor(profile?.emberColor));
          if (color) colors[key] = color;
        }
        update();
      },
      read: () => ({ ...colors })
    };
  }

  function renderNameParticles(style) {
    const layer = document.createElement('span');
    layer.className = 'member-name-particles';
    layer.setAttribute('aria-hidden', 'true');
    const embers = style === 'embers';
    if (!embers) layer.classList.add('member-name-particles--floating');
    const count = embers ? (liteEffects ? 12 : 26) : (liteEffects ? 9 : 18);

    for (let index = 0; index < count; index++) {
      const particle = document.createElement('span');
      // Scatter particles across the upper edge, lower edge and behind the lettering.
      const band = index % 5;
      const x = 4 + (index * 41 % 93);
      const y = band < 2 ? 9 + (index * 7 % 26)
        : band < 4 ? 68 + (index * 7 % 27) : 36 + (index * 3 % 33);
      if (embers) {
        particle.style.setProperty('--ember-x', x + '%');
        particle.style.setProperty('--ember-y', y + '%');
        particle.style.setProperty('--ember-size', (.035 + (index * 7 % 11) / 250) + 'em');
        particle.style.setProperty('--ember-delay', -(index * 193 % 1800) + 'ms');
        particle.style.setProperty('--ember-drift', ((index * 3 % 9) - 4) + 'px');
      } else {
        particle.dataset.depth = ['near', 'far', 'middle'][index % 3];
        particle.style.setProperty('--name-particle-x', x + '%');
        particle.style.setProperty('--name-particle-y', y + '%');
        particle.style.setProperty('--name-particle-size', (.13 + (index * 7 % 13) / 100) + 'em');
        particle.style.setProperty('--name-particle-delay', -(index * 557 % 3600) + 'ms');
        particle.style.setProperty('--name-particle-pace', (index * 137 % 800) + 'ms');
      }
      layer.append(particle);
    }
    return layer;
  }

  const glowParts = [
    { key: 'name', label: 'Name', color: '#c084fc', scale: .24 },
    { key: 'photo', label: 'Photo', color: '#a855f7', scale: .55 },
    { key: 'badges', label: 'Badges', color: '#c084fc', scale: .14 },
    { key: 'socials', label: 'Social icons', color: '#c084fc', scale: .14 },
    { key: 'sectionText', label: 'Section text', color: '#c084fc', scale: .22 },
    { key: 'sectionPanels', label: 'Section panels', color: '#c084fc', scale: .48 }
  ];

  function glowSettings(profile) {
    return Object.fromEntries(glowParts.map(({ key, color }) => {
      const custom = profile?.glows?.[key];
      const legacyIntensity = key === 'photo' ? 55 : key === 'name' && profile?.nameGlow === true ? 75 : 0;
      const intensity = Number.isInteger(custom?.intensity) && custom.intensity >= 0 && custom.intensity <= 100
        ? custom.intensity : legacyIntensity;
      return [key, { color: sectionColor(custom?.color) || color, intensity }];
    }));
  }

  function applyGlows(container, profile) {
    const settings = glowSettings(profile);
    for (const { key, scale } of glowParts) {
      const { color, intensity } = settings[key];
      const shadow = '0 0 ' + Math.round(intensity * scale) + 'px color-mix(in srgb, ' + color + ' ' + intensity + '%, transparent)';
      container.style.setProperty('--glow-' + key, intensity ? shadow : '0 0 0 transparent');
    }
  }

  function typingSpeed(value) {
    return Number.isInteger(value) && value >= 45 && value <= 180 ? value : 110;
  }

  function photoFrameSettings(border) {
    return {
      style: ['solid', 'dashed', 'dotted'].includes(border?.style) ? border.style : 'none',
      color: sectionColor(border?.color) || '#c6b5e6',
      width: Number.isInteger(border?.width) && border.width >= 1 && border.width <= 8 ? border.width : 2
    };
  }

  function applyPhotoFrame(header, value) {
    const frame = photoFrameSettings(value);
    if (frame.style === 'none') {
      header.style.removeProperty('--profile-photo-frame');
    } else {
      header.style.setProperty('--profile-photo-frame', frame.width + 'px ' + frame.style + ' ' + frame.color);
    }
  }

  function render(container, profile, avatarUrl, loadSectionPhoto, preview = false) {
    applyGlows(container, profile);
    const particleStyle = nameParticleStyle(profile);
    applyNameParticleColor(container, particleStyle, profile);
    container.classList.toggle('member-lite-effects', liteEffects);
    const tint = profile.sectionIconColor;
    if (typeof tint === 'string' && /^#[0-9a-f]{6}$/i.test(tint)) {
      container.style.setProperty('--section-icon-color', tint);
    } else {
      container.style.removeProperty('--section-icon-color');
    }

    const header = document.createElement('div');
    header.className = 'member-profile-header';
    applyPhotoFrame(header, profile.profileBorder);
    if (avatarUrl) header.append(createAvatar(avatarUrl));
    const title = document.createElement('h1');
    title.className = 'member-profile-name';
    const name = document.createElement('span');
    name.className = 'member-name-text';
    name.textContent = profile.name;
    if (['rainbow', 'typing'].includes(profile.nameEffect)) name.dataset.effect = profile.nameEffect;
    if (profile.nameEffect === 'typing') {
      // Keep the full accessible name and layout while revealing whole graphemes.
      title.setAttribute('aria-label', profile.name);
      const speed = typingSpeed(profile.typingSpeed);
      const letters = typeof Intl.Segmenter === 'function'
        ? Array.from(new Intl.Segmenter().segment(profile.name), item => item.segment)
        : Array.from(profile.name);
      name.style.setProperty('--typing-speed', speed + 'ms');
      name.replaceChildren(...letters.map((segment, index) => {
        const letter = document.createElement('span');
        letter.setAttribute('aria-hidden', 'true');
        letter.textContent = segment;
        letter.style.setProperty('--typing-delay', (index + 1) * speed + 'ms');
        return letter;
      }));
    }
    title.append(name);
    if (particleStyle !== 'none') {
      title.dataset.particles = particleStyle;
      title.append(renderNameParticles(particleStyle));
    }
    header.append(title);

    const extras = window.dimensionProfileExtras;
    const preset = profile.extras?.preset;
    if (extras?.presetIds.has(preset) && preset !== 'none') container.dataset.preset = preset;
    else delete container.dataset.preset;

    const badges = window.dimensionBadges.render(profile);
    const badgesAbove = profile.profileLayout?.badges === 'above';
    if (badgesAbove && badges) {
      title.before(badges);
    } else if (badges) {
      title.after(badges);
    }

    const links = document.createElement('ul');
    links.className = 'member-links member-social-links';
    links.setAttribute('aria-label', 'Socials and links');
    const { platforms, icon, href } = window.dimensionSocialIcons;
    const discord = href('discord', profile.connections?.discord)
      || (Array.isArray(profile.customLinks) && profile.customLinks.find(link => href('discord', link?.url))?.url);
    let presence;
    if (discord && window.dimensionDiscordPresence) {
      presence = document.createElement('p');
      presence.className = 'member-discord-status';
      presence.dataset.discordId = discord.split('/').at(-1);
      presence.setAttribute('role', 'status');
      presence.setAttribute('aria-label', 'Discord status');
      presence.hidden = true;
      (badges && !badgesAbove ? badges : title).after(presence);
    }
    for (const [platform, { label }] of Object.entries(platforms)) {
      const destination = href(platform, profile.connections?.[platform]);
      if (!destination) continue;
      const anchor = document.createElement('a');
      anchor.href = destination;
      if (platform !== 'youtube') anchor.dataset.statsUrl = profile.connections[platform];
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.setAttribute('aria-label', label);
      anchor.title = label;
      anchor.append(icon(platform));
      const item = document.createElement('li');
      item.append(anchor);
      links.append(item);
    }
    appendCustomLinks(links, profile.customLinks, true);
    const anilist = window.dimensionAniList;
    const { enabled, username } = anilist?.settings(profile.anilist) || {};
    const previousList = container.querySelector(':scope > .member-anilist');
    const previousComments = container.querySelector(':scope > .member-profile-comments');
    if (enabled && username) {
      const item = document.createElement('li');
      const anchor = document.createElement('a');
      anchor.href = 'https://anilist.co/user/' + encodeURIComponent(username) + '/';
      anchor.dataset.statsUrl = anchor.href;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.title = 'AniList profile';
      anchor.setAttribute('aria-label', 'Open AniList profile for @' + username);
      anchor.append(window.dimensionSocialIcons.linkIcon('anilist.co'));
      item.append(anchor);
      links.append(item);
    }
    const featured = extras?.featuredCard(profile.extras?.featured);
    if (featured) header.append(featured);
    if (links.childElementCount) header.append(links);
    container.replaceChildren(header);
    watchParticles(container, title);
    if (presence) void window.dimensionDiscordPresence.refresh(presence);

    const sections = profileSections(profile);
    const builtIn = {};
    if (enabled && username) {
      const status = anilist.visibleStatus(profile.anilistStatus);
      const customList = status === 'CUSTOM' ? anilist.customListName(profile.anilistCustomList) : '';
      const sameList = previousList?.dataset.anilistUsername === username
        && previousList.dataset.anilistStatus === status && previousList.dataset.anilistCustomList === customList;
      const list = sameList ? previousList : anilist.render(username, status, customList);
      anilist.applyAppearance(list, profile.anilistAppearance, profile.anilistTitleColors);
      anilist.applyNote(list, profile.anilistNote);
      builtIn.anilist = list;
    }
    const comments = window.dimensionProfileComments;
    if (comments && profile.showComments !== false) {
      const thread = previousComments || comments.render(preview);
      comments.applyAppearance(thread, profile.commentAppearance);
      builtIn.comments = thread;
    }

    let index = 0;
    for (const key of sectionOrder(profile.sectionOrder, sections.length)) {
      const content = key === 'section' ? renderSection(sections[index++], loadSectionPhoto) : builtIn[key];
      if (content) container.append(content);
    }
    container.hidden = false;
  }

  async function loadAvatar(client, path) {
    if (!path) return null;
    const { data, error } = await window.vortexMedia.download(client,'dimension-avatars',path);
    return !error && data ? URL.createObjectURL(data) : null;
  }

  window.dimensionProfile = { render, liteEffects, glowParts, glowSettings, applyGlows, typingSpeed, photoFrameSettings, applyPhotoFrame, profileSections, sectionOrder, builtInSections, sectionPhotoPosition, sectionPhotoLayout, sectionPhotoPlacements, sectionPhotoSizes, sectionAppearance, sectionRanges, sectionFonts, nameParticleOptions, nameParticleStyle, applyNameParticleColor, nameParticleColorEditor, createAvatar, loadAvatar, sectionUrl, setEntryColor, prepareEntrySurface, setEntryAvatar, revealEntry };
})();

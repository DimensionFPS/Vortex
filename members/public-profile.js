(() => {
  const page = document.querySelector('.member-page');
  const status = document.getElementById('profile-status');
  const retry = document.getElementById('retry-profile');
  const container = document.getElementById('member-profile');
  const { username, config, request, profile: profileRequest, draft, previewMedia } = window.dimensionPublicProfileData;

  function finish(message = '') {
    status.textContent = message;
    page.removeAttribute('aria-busy');
  }

  if (!username) {
    finish('Profile not found.');
    return;
  }
  if (!config) {
    finish('Member profiles are not configured for this preview.');
    return;
  }

  async function showAvatar(path, header, entrance) {
    header.classList.add('is-waiting-for-avatar');
    try {
      const response = draft ? await fetch(previewMedia('avatar', path))
        : window.vortexMedia.managed(path) ? await fetch(window.vortexMedia.url(path)) : await request('/storage/v1/object/dimension-avatars/' + encodeURIComponent(path));
      if (!response.ok) return;
      const url = URL.createObjectURL(await response.blob());
      try {
        const avatar = window.dimensionProfile.createAvatar(url);
        await avatar.decode();
        const ring = header.querySelector('.member-avatar-ring');
        (ring || header).prepend(avatar);
        if (entrance) await window.dimensionProfile.setEntryAvatar(entrance, url);
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch {
      // A missing image should not prevent the profile from opening.
    } finally {
      header.classList.remove('is-waiting-for-avatar');
    }
  }

  async function loadTrack(path) {
    if (draft) return previewMedia('track', path);
    if (window.vortexMedia.managed(path)) return window.vortexMedia.url(path);
    const response = await request('/storage/v1/object/sign/dimension-tracks/' + encodeURIComponent(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: 900 }),
      timeout: 6000
    });
    const { signedURL } = await response.json();
    return typeof signedURL === 'string' && signedURL.startsWith('/object/sign/')
      ? config.url + '/storage/v1' + signedURL
      : null;
  }

  async function showProfile() {
    const profile = await profileRequest;
    if (profile === undefined) throw new Error('Profile request failed');
    if (!profile) {
      finish(draft ? 'This private preview link has expired or been revoked.'
        : 'This profile hasn’t been published or the link is incorrect.');
      return;
    }

    const mode = document.getElementById('lite-mode');
    let lite = matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData === true;
    try { lite ||= localStorage.getItem('vortex.lite') === 'yes'; } catch {}
    mode.hidden = false;
    mode.checked = lite;
    mode.onchange = () => {
      try { localStorage.setItem('vortex.lite',mode.checked ? 'yes' : 'no'); } catch {}
      location.reload();
    };
    if (lite) {
      document.body.classList.add('vortex-lite');
      Object.assign(profile,{background:null,backgroundEffect:'none',nameParticles:'none',
        nameEffect:'none',cursorSettings:null,openingAnimation:'none',audioVisualizer:false});
    }
    const profileNav = document.querySelector('.member-profile-nav');
    profileNav.querySelector('.member-profile-invite').hidden = profile.profileLayout?.showInvite === false;
    const album = window.dimensionMusicAlbum;
    const songs = album.songs(profile);
    const track = songs[0]?.track || profile.track;
    const background = window.dimensionBackground;
    if (profile.background && background) {
      const show = background.player(document.getElementById('public-background'));
      const source = draft ? previewMedia('background', profile.background) : background.url(profile.background, username);
      show(source, background.format(profile.background));
    }
    const effects = window.dimensionProfileEffects;
    if (effects && effects.normalize(profile.backgroundEffect) !== 'none') {
      const showEffects = effects.player(document.getElementById('public-effects'));
      showEffects(profile.backgroundEffect);
    }
    const photoUrls = new Map();
    function loadSectionPhoto(path) {
      if (!photoUrls.has(path)) {
        const resource = path.split('/').map(encodeURIComponent).join('/');
        const image = draft ? fetch(previewMedia('photo', path))
          : window.vortexMedia.managed(path) ? fetch(window.vortexMedia.url(path)) : request('/storage/v1/object/dimension-section-photos/' + resource);
        photoUrls.set(path, image.then(async response => response.ok ? URL.createObjectURL(await response.blob()) : null));
      }
      return photoUrls.get(path);
    }
    window.dimensionProfile.render(container, profile, undefined, loadSectionPhoto);
    document.title = profile.name + ' | Vortex';
    const kon = profile.openingAnimation === 'kon';
    const enter = document.getElementById('enter-profile');
    const view = window.dimensionProfile;
    if (kon) view.prepareEntrySurface(enter, 'kon');
    if (profile.avatar) void showAvatar(profile.avatar, container.querySelector('.member-profile-header'), kon ? enter : null);

    function showCursor() {
      if (profile.cursorSettings) window.dimensionCursor.player(document.body)(profile.cursorSettings);
    }

    if (!lite && (track || kon)) container.hidden = true;
    const openFragment = window.dimensionProfileNavigation.setup(container, profile.profileLayout?.showSections);
    const music = track && window.dimensionMusicPlayer.prepare(container, profile);
    const albumView = album.render(songs, async cover => {
      const response = draft ? await fetch(previewMedia('avatar', cover))
        : window.vortexMedia.managed(cover) ? await fetch(window.vortexMedia.url(cover)) : await request('/storage/v1/object/dimension-avatars/' + encodeURIComponent(cover));
      return response.ok ? response.blob() : null;
    }, song => music.switchTrack(loadTrack(song.track), true), { appearance: profile.musicAlbum?.appearance });
    const header = container.querySelector('.member-profile-header');
    if (albumView) header.append(albumView);
    if (music) music.enableRoom(albumView, songs);
    const preference = document.getElementById('lite-preference');
    const tools = document.createElement('footer');
    tools.className = 'profile-tools';
    const last = container.lastElementChild;
    (last?.matches('.member-profile-comments') ? last : container).append(tools);
    tools.append(preference);
    preference.hidden = false;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData) {
      mode.disabled = true;
      preference.querySelector('small').append(' (device setting)');
    }
    if (!draft) window.vortexCommunity.actions(tools,window.dimensionProfileComments.rpc,username);
    if (music && profile.extras?.showNowPlaying === true) {
      window.dimensionMusicPlayer.nowPlaying(header, music.audio, albumView, songs, music.play);
    }
    if (draft) {
      const notice = document.createElement('p');
      notice.className = 'member-draft-notice';
      notice.textContent = 'Private draft preview';
      header.prepend(notice);
    } else if (profile.extras?.stats === true) {
      window.dimensionProfileExtras.trackStats(container, username, request);
    }
    let entered = false;

    const skip = document.getElementById('skip-entry');
    function revealProfile() {
      skip.hidden = true;
      profileNav.inert = false;
      document.body.classList.remove('member-entry-active');
      container.hidden = false;
      if (kon) music?.reveal();
      if (!openFragment()) container.querySelector('h1').focus({ preventScroll: true });
      showCursor();
    }

    function showEntrance() {
      view.setEntryColor(enter, profile.entryBackground);
      if (!kon) view.prepareEntrySurface(enter, profile.openingAnimation);
      profileNav.inert = true;
      document.body.classList.add('member-entry-active');
      enter.hidden = false;
      skip.hidden = false;
      skip.onclick = () => {
        entered = true;
        enter.hidden = true;
        revealProfile();
        music?.offerPlayback();
      };
      enter.addEventListener('click', () => {
        skip.hidden = true;
        enter.disabled = true;
        entered = true;
        if (kon) music?.start(true);
        try {
          view.revealEntry(enter, profile.openingAnimation, revealProfile);
        } catch {
          enter.hidden = true;
          revealProfile();
        }
        if (!kon) music?.start();
      }, { once: true });
    }

    if (!lite && (kon || track)) {
      showEntrance();
    } else {
      if (lite) music?.offerPlayback();
      showCursor();
      openFragment();
    }
    window.dimensionProfileLayout.applyPublic(profileNav, profile);
    finish();

    if (track && !await music.switchTrack(loadTrack(track)) && !kon && !entered) {
      enter.hidden = true;
      revealProfile();
    }
  }

  retry.addEventListener('click', () => location.reload());
  showProfile().catch(() => {
    finish(draft ? 'Could not load this private preview. Please try again.' : 'Could not load this profile. Please try again.');
    retry.hidden = false;
  });
})();

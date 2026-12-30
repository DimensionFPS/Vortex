(() => {
  function createAudio() {
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'none';
    audio.loop = true;
    audio.volume = .7;
    try {
      const saved = localStorage.getItem('vortex.volume');
      if (saved !== null && Number(saved) >= 0 && Number(saved) <= 1) audio.volume = Number(saved);
    } catch {}
    return audio;
  }

  function visualizer(audio, meter) {
    const bars = meter?.getContext('2d');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const lite = window.dimensionProfile.liteEffects;
    const spokes = Array.from({ length: 64 }, (_, index) => {
      const angle = index / 64 * Math.PI * 2 - Math.PI / 2;
      return { x: Math.cos(angle), y: Math.sin(angle) };
    });
    const waveformPoints = lite ? 64 : 112;
    const waveform = Array.from({ length: waveformPoints }, (_, index) => {
      const progress = index / (waveformPoints - 1);
      const angle = progress * Math.PI * 2 - Math.PI / 2;
      return { x: Math.cos(angle), y: Math.sin(angle),
        taper: Math.sin(progress * Math.PI) ** 2, sample: Math.round(progress * 720) };
    });
    const bins = new Uint8Array(1024);
    const samples = new Float32Array(2048);
    let canvas;
    let graphics;
    let context;
    let analyser;
    let ring;
    let style;
    let color;
    let dots;
    let gain;
    let pulse = 0;
    let frame = 0;
    let last = 0;
    let visible = false;
    let playing = false;
    const observer = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.target !== ring) continue;
        visible = entry.isIntersecting;
        sync();
      }
    }) : null;

    function updateAnalysis() {
      if (analyser) analyser.fftSize = style === 'waveform' || style === 'pulse' ? 2048 : 128;
    }

    let spectrum;
    function drawSpectrum() {
      spectrum.clearRect(0, 0, 960, 960);
      spectrum.beginPath();
      const scale = analyser ? analyser.frequencyBinCount / 64 : 1;
      for (let i = 0; i < 128; i++) {
        const frequency = Math.abs(64 - i);
        const energy = bins[Math.floor(frequency * .68 * scale)] / 255;
        const angle = Math.PI * i / 64;
        const x = Math.sin(angle), y = Math.cos(angle);
        const tip = 386 + Math.min(1, energy * gain) ** 2 * 88;
        spectrum.moveTo(480 + 379 * x, 480 + 379 * y);
        spectrum.lineTo(480 + tip * x, 480 + tip * y);
      }
      spectrum.stroke();
    }

    function drawMeter() {
      bars.clearRect(0, 0, meter.width, meter.height);
      bars.strokeStyle = color;
      bars.lineWidth = 6;
      bars.lineCap = 'round';
      bars.beginPath();
      // The waveform and pulse modes use a larger FFT than the avatar bars.
      const scale = analyser ? analyser.frequencyBinCount / 64 : 1;
      let bin = 0;
      for (let i = 0; i < 12; i++) {
        const end = Math.round((i + 1) ** 1.5 * scale);
        let peak = 0;
        while (bin < end) peak = Math.max(peak, bins[bin++]);
        const height = Math.min(1, peak / 255 * gain) * 19;
        bars.moveTo(i * 10 + 5, 24 - height);
        bars.lineTo(i * 10 + 5, 24 + height);
      }
      bars.stroke();
      if (spectrum) drawSpectrum();
    }

    function stopDrawing() {
      cancelAnimationFrame(frame);
      frame = last = 0;
      pulse = 0;
      if (bars && color) {
        bins.fill(0);
        drawMeter();
      }
      if (graphics) {
        graphics.resetTransform();
        graphics.clearRect(0, 0, canvas.width, canvas.height);
      }
    }

    function sync() {
      if ((bars || (ring && visible)) && analyser && graphics && playing && !motion.matches
        && !document.hidden && !audio.muted && audio.volume > 0) {
        if (!frame) frame = requestAnimationFrame(draw);
      } else {
        stopDrawing();
      }
    }

    function attach(profile, settings) {
      const header = profile.querySelector('.member-profile-header');
      const previous = ring;
      if (!header || settings.audioVisualizer === false) {
        if (ring) {
          const avatar = ring.querySelector('.member-avatar');
          if (avatar) ring.before(avatar);
          ring.remove();
        }
        ring = null;
      } else if (ring?.parentElement !== header) {
        ring = document.createElement('div');
        ring.className = 'member-avatar-ring';
        const avatar = header.querySelector('.member-avatar');
        if (avatar) ring.append(avatar);
        if (canvas) ring.append(canvas);
        header.prepend(ring);
      }

      if (style !== settings.visualizerStyle) {
        style = settings.visualizerStyle;
        dots = style === 'dots';
        updateAnalysis();
        pulse = 0;
      }
      gain = settings.visualizerSensitivity === 'high' ? 1.45
        : settings.visualizerSensitivity === 'low' ? .75 : 1;
      color = typeof settings.visualizerColor === 'string' && /^#[0-9a-f]{6}$/i.test(settings.visualizerColor)
        ? settings.visualizerColor : '#e5bcff';
      if (previous !== ring) {
        if (previous) observer?.unobserve(previous);
        visible = !observer;
        if (ring) observer?.observe(ring);
      }
      sync();
    }

    function resume() {
      if (!analyser && ((!ring && !bars) || motion.matches)) return;
      try {
        if (!analyser) {
          const AudioContext = window.AudioContext || window.webkitAudioContext;
          if (!AudioContext) return;
          canvas = document.createElement('canvas');
          canvas.setAttribute('aria-hidden', 'true');
          graphics = canvas.getContext('2d');
          if (!graphics) return;
          context = new AudioContext();
          analyser = context.createAnalyser();
          updateAnalysis();
          analyser.connect(context.destination);
          context.createMediaElementSource(audio).connect(analyser);
          ring?.append(canvas);
        }
        void context.resume().catch(() => {});
        sync();
      } catch {
        // Keep audio playback available when Web Audio is unavailable.
      }
    }

    function drawWaveform(center, radius, size) {
      analyser.getFloatTimeDomainData(samples);
      graphics.beginPath();
      for (const { x, y, taper, sample } of waveform) {
        const displacement = Math.max(-1, Math.min(1, samples[sample] * gain * 3));
        const distance = radius + displacement * taper * size * .095;
        graphics.lineTo(center + x * distance, center + y * distance);
      }
      graphics.closePath();
      graphics.stroke();
    }

    function drawPulse(center, radius, size, attack, release) {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) sum += sample ** 2;
      const target = Math.min(1, Math.sqrt(sum / samples.length) * gain * 3.5);
      pulse += (target - pulse) * (target > pulse ? attack : release);
      graphics.beginPath();
      graphics.arc(center, center, radius + pulse * size * .045, 0, Math.PI * 2);
      graphics.stroke();
      graphics.globalAlpha = .2 + pulse * .55;
      graphics.lineWidth = 1.5;
      graphics.beginPath();
      graphics.arc(center, center, radius + size * (.024 + pulse * .065), 0, Math.PI * 2);
      graphics.stroke();
      graphics.globalAlpha = 1;
    }

    function draw(now) {
      frame = requestAnimationFrame(draw);
      const elapsed = now - last;
      if (elapsed < (lite ? 32 : 15)) return;
      last = now;
      if (bars || (style !== 'waveform' && style !== 'pulse')) analyser.getByteFrequencyData(bins);
      if (bars) drawMeter();
      if (spectrum || !ring || !visible) return;
      const size = canvas.clientWidth;
      if (!size) return;
      const pixels = Math.round(size * Math.min(devicePixelRatio || 1, lite ? 1 : 2));
      if (canvas.width !== pixels) canvas.width = canvas.height = pixels;
      graphics.setTransform(pixels / size, 0, 0, pixels / size, 0, 0);
      graphics.clearRect(0, 0, size, size);
      const center = size / 2;
      const radius = size * .38;
      graphics.lineWidth = 2.5;
      graphics.lineCap = 'round';
      graphics.strokeStyle = graphics.fillStyle = color;
      if (style === 'waveform') return drawWaveform(center, radius, size);
      if (style === 'pulse') {
        const attack = 1 - Math.exp(-elapsed / 45);
        const release = 1 - Math.exp(-elapsed / 180);
        return drawPulse(center, radius, size, attack, release);
      }

      // Anchor the spokes just outside the photo, including avatars loaded after entry.
      const avatarRadius = (ring.querySelector('.member-avatar')?.offsetWidth || 104) / 2 + 1;
      for (let i = 0; i < spokes.length; i += lite ? 2 : 1) {
        const { x, y } = spokes[i];
        const energy = Math.min(1, bins[i] / 255 * gain);
        const tip = avatarRadius + 2 + energy * size * .105;
        const tipX = center + x * tip;
        const tipY = center + y * tip;
        graphics.globalAlpha = .45 + energy * .55;
        graphics.beginPath();
        if (dots) {
          graphics.arc(tipX, tipY, 1.8, 0, Math.PI * 2);
          graphics.fill();
        } else {
          graphics.moveTo(center + x * avatarRadius, center + y * avatarRadius);
          graphics.lineTo(tipX, tipY);
          graphics.stroke();
        }
      }
      graphics.globalAlpha = 1;
    }

    motion.addEventListener('change', () => {
      if (!motion.matches && !audio.paused) resume();
      sync();
    });
    document.addEventListener('visibilitychange', sync);
    audio.addEventListener('volumechange', sync);
    for (const event of ['playing', 'waiting', 'pause', 'error', 'emptied']) {
      audio.addEventListener(event, () => {
        playing = event === 'playing';
        if (event === 'pause' && audio.paused && context?.state === 'running') {
          void context.suspend().catch(() => {});
        }
        sync();
      });
    }

    return { attach, resume, spectrum(target) {
      spectrum = target?.getContext('2d');
      if (!spectrum) return;
      const tint = spectrum.createLinearGradient(130, 0, 830, 960);
      tint.addColorStop(0, '#95e6fc');
      tint.addColorStop(.5, '#bfa0ff');
      tint.addColorStop(1, '#ffabbd');
      spectrum.lineCap = 'round';
      spectrum.lineWidth = 6;
      spectrum.strokeStyle = tint;
      drawSpectrum();
    } };
  }

  function prepare(profile, settings) {
    const status = document.getElementById('profile-status');
    const nav = document.querySelector('.member-profile-nav');
    const audio = createAudio();
    let entered = false;
    let waitingForReveal = false;
    let needsPlay = false;
    let unavailable = false;
    let selection = 0;

    const controls = document.createElement('div');
    controls.className = 'member-music member-positioned-control';
    controls.hidden = true;
    const mute = document.createElement('button');
    mute.type = 'button';
    mute.setAttribute('aria-label', 'Mute music');
    mute.setAttribute('aria-pressed', 'false');
    mute.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5z"/><path class="member-waves" d="M15 9a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/><path class="member-muted" d="m16 10 5 5m0-5-5 5"/></svg>';
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '1';
    slider.step = '0.01';
    slider.value = String(audio.volume);
    slider.setAttribute('aria-label', 'Music volume');
    controls.append(mute, slider);
    let meter;
    if (!document.body.classList.contains('vortex-lite')) {
      meter = document.createElement('canvas');
      meter.width = 120;
      meter.height = 48;
      meter.setAttribute('aria-hidden', 'true');
      controls.append(meter);
    }
    const visual = visualizer(audio, meter);
    nav.prepend(controls);

    function showVolume() {
      const level = Math.round(audio.volume * 100) + '%';
      slider.style.setProperty('--volume-level', level);
      slider.setAttribute('aria-valuetext', level);
    }
    showVolume();
    audio.addEventListener('volumechange', showVolume);
    let lastVolume = audio.volume || .7;
    mute.addEventListener('click', () => {
      if (needsPlay) {
        play();
        return;
      }
      if (!audio.volume) {
        audio.volume = lastVolume;
        slider.value = String(lastVolume);
        try { localStorage.setItem('vortex.volume',slider.value); } catch {}
        audio.muted = false;
      } else audio.muted = !audio.muted;
      mute.setAttribute('aria-pressed', String(audio.muted));
      mute.focus();
    });
    slider.addEventListener('input', () => {
      audio.volume = Number(slider.value);
      try { localStorage.setItem('vortex.volume',slider.value); } catch {}
      if (audio.volume) lastVolume = audio.volume;
      audio.muted = false;
      mute.setAttribute('aria-pressed', String(!audio.volume));
    });

    function playError() {
      unavailable = true;
      controls.hidden = true;
      status.textContent = 'The profile music is unavailable.';
    }

    function play() {
      // Now Playing and the navigation button both opt into future track changes.
      entered = true;
      if (!audio.src) return Promise.resolve(false);
      const current = selection;
      controls.hidden = waitingForReveal;
      visual.resume();
      return audio.play().then(() => {
        if (current !== selection) return false;
        if (status.textContent === 'The profile music is unavailable.') status.textContent = '';
        needsPlay = false;
        mute.setAttribute('aria-label', 'Mute music');
        mute.setAttribute('aria-pressed', String(audio.muted || !audio.volume));
        return true;
      }).catch(error => {
        if (current !== selection || error.name === 'AbortError') return false;
        if (error.name !== 'NotAllowedError') {
          playError();
          return false;
        }
        needsPlay = true;
        mute.setAttribute('aria-label', 'Play music');
        mute.setAttribute('aria-pressed', 'true');
        return false;
      });
    }

    audio.addEventListener('error', playError);
    return {
      audio, play,
      enableRoom(album, songs) { listeningRoom(controls, this, profile, settings, album, songs, visual); },
      async switchTrack(source, userSelected = false) {
        if (userSelected) entered = true;
        const current = ++selection;
        unavailable = false;
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        if (entered) visual.resume();
        const url = await source.catch(() => null);
        if (current !== selection) return true;
        if (!url) {
          playError();
          return false;
        }
        audio.src = url;
        return entered ? play() : true;
      },
      offerPlayback() {
        if (unavailable) return;
        controls.hidden = false;
        needsPlay = true;
        mute.setAttribute('aria-label','Play music');
        mute.setAttribute('aria-pressed','true');
        visual.attach(profile,settings);
      },
      start(quiet = false) {
        if (unavailable) return;
        entered = true;
        waitingForReveal = quiet;
        audio.muted = quiet;
        visual.attach(profile, settings);
        if (audio.src) play();
        else visual.resume();
      },
      reveal() {
        if (!waitingForReveal) return;
        waitingForReveal = false;
        if (unavailable || !audio.src) {
          audio.muted = false;
          return;
        }
        audio.currentTime = 0;
        audio.muted = false;
        play();
      }
    };
  }

  function listeningRoom(controls, player, profile, settings, album, songs, visual) {
    const room = document.querySelector('.listening-room');
    const expand = document.createElement('button');
    expand.type = 'button';
    expand.className = 'music-expand';
    expand.title = 'Open listening room';
    expand.setAttribute('aria-label', expand.title);
    expand.setAttribute('aria-haspopup', 'dialog');
    expand.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/></svg>';
    controls.append(expand);
    const home = controls.parentElement;
    const { audio, play } = player;
    const covers = [...(album?.querySelectorAll('.member-album-cover') || [])];
    const transport = room.querySelector('.room-transport');
    const queue = room.querySelector('.room-queue');
    const auto = room.querySelector('.room-info button');
    const record = room.querySelector('.room-vinyl canvas').getContext('2d');
    const haze = room.querySelector('.room-haze').getContext('2d');
    const status = room.querySelector('.room-status');
    const track = room.querySelector('.room-info span');
    const spectrum = room.querySelector('.room-spectrum');
    let release;
    let active = -1;

    const rows = covers.map((cover, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      const number = document.createElement('span');
      number.textContent = String(i + 1).padStart(2, '0');
      button.append(number, songs[i].title);
      button.onclick = () => cover.click();
      queue.append(button);
      return button;
    });
    if (rows.length < 2) queue.hidden = true;
    else {
      auto.hidden = false;
      auto.title = 'Continue to the next song when this one ends';
      auto.onclick = () => {
        audio.loop = !audio.loop;
        auto.setAttribute('aria-pressed', String(!audio.loop));
      };
      audio.addEventListener('ended', () => {
        if (audio.loop) return;
        const index = covers.findIndex(button => button.getAttribute('aria-pressed') === 'true');
        covers[(index + 1) % covers.length].click();
      });
    }

    function artwork() {
      // Profile image URLs are revoked after decoding. Reuse the decoded pixels.
      const image = covers[active]?.querySelector('img') || profile.querySelector('.member-avatar');
      record?.clearRect(0, 0, 480, 480);
      haze?.clearRect(0, 0, 24, 24);
      if (!image?.naturalWidth) return;
      const w = image.naturalWidth, h = image.naturalHeight, size = Math.min(w,h);
      record?.drawImage(image, (w-size)/2, (h-size)/2, size, size, 0, 0, 480, 480);
      haze?.drawImage(image, 0, 0, 24, 24);
    }
    const albumStatus = album?.querySelector('.member-album-status');
    function showError() {
      const failed = audio.error || albumStatus?.textContent;
      const message = failed ? 'This track is unavailable. Try again or choose another.' : '';
      if (status.textContent !== message) status.textContent = message;
    }
    const observer = new MutationObserver(changes => {
      for (const change of changes) {
        if (change.target === albumStatus) showError();
        if (change.addedNodes[0]?.tagName === 'IMG') artwork();
      }
    });
    function update(index) {
      room.toggleAttribute('data-playing', !audio.paused && !audio.ended && !audio.error);
      showError();
      if (active === index) return;
      active = index;
      track.textContent = rows.length > 1 ? 'Track ' + String(index + 1).padStart(2,'0') + ' / ' + String(rows.length).padStart(2,'0') : 'Profile soundtrack';
      rows.forEach((row, i) => row.setAttribute('aria-pressed', String(i === index)));
      artwork();
    }

    expand.onclick = () => {
      active = -1;
      room.showModal();
      room.scrollTop = 0;
      room.append(controls);
      release = nowPlaying(transport, audio, album, songs, play, update, settings.name);
      visual.spectrum(spectrum);
      observer.observe(profile.querySelector('.member-profile-header'), {childList:true, subtree:true});
    };
    room.querySelector('.room-top button').onclick = () => room.close();
    room.onclose = () => {
      observer.disconnect();
      visual.spectrum(null);
      release();
      home.prepend(controls);
      if (!controls.hidden) expand.focus({preventScroll:true});
    };
  }

  function nowPlaying(target, audio, album, songs, play, onTrack, name) {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const covers = [...(album?.querySelectorAll('.member-album-cover') || [])];
    const control = document.createElement('section');
    control.className = 'member-now-playing';
    control.setAttribute('aria-label', 'Now playing');
    const title = document.createElement('p');
    title.setAttribute('aria-live', 'polite');
    const seek = document.createElement('input');
    seek.type = 'range';
    seek.min = '0';
    seek.step = '.1';
    seek.setAttribute('aria-label', 'Song progress');
    const currentSong = () => Math.max(0, covers.findIndex(button => button.getAttribute('aria-pressed') === 'true'));
    function button(label, action) {
      const control = document.createElement('button');
      control.type = 'button';
      control.textContent = label;
      control.addEventListener('click', action);
      return control;
    }
    const toggle = button('Play', () => audio.paused ? void play() : audio.pause());
    function step(amount) {
      covers[(currentSong() + amount + covers.length) % covers.length].click();
    }
    const previous = button('Previous', () => step(-1));
    const next = button('Next', () => step(1));
    previous.hidden = next.hidden = covers.length < 2;
    seek.addEventListener('input', () => {
      if (Number.isFinite(audio.duration)) audio.currentTime = seek.valueAsNumber;
    });
    const byline = onTrack && document.createElement('span');
    const timer = onTrack && document.createElement('div');
    const clock = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
    if (onTrack) {
      byline.textContent = name;
      timer.className = 'room-time';
      timer.append(document.createElement('span'), document.createElement('span'));
      toggle.className = 'room-play';
      previous.className = 'room-prev';
      next.className = 'room-next';
    }
    function update() {
      control.hidden = !audio.getAttribute('src') && !covers.length;
      const index = currentSong();
      const label = songs[index]?.title || 'Background music';
      if (title.textContent !== label) title.textContent = label;
      const playing = audio.paused ? 'Play' : 'Pause';
      if (toggle.textContent !== playing) toggle.textContent = playing;
      toggle.disabled = !audio.getAttribute('src');
      const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      seek.disabled = !duration;
      seek.max = String(duration || 1);
      seek.value = String(audio.currentTime || 0);
      if (onTrack) {
        toggle.setAttribute('aria-label', playing);
        seek.style.setProperty('--played', (duration ? audio.currentTime / duration * 100 : 0) + '%');
        timer.firstChild.textContent = clock(audio.currentTime || 0);
        timer.lastChild.textContent = clock(duration);
        seek.setAttribute('aria-valuetext', timer.firstChild.textContent + ' of ' + timer.lastChild.textContent);
        onTrack(index);
      }
    }
    for (const event of ['timeupdate','durationchange','emptied','loadstart','play','pause','error','ended']) {
      audio.addEventListener(event, update, options);
    }
    album?.addEventListener('click', update, options);
    update();
    if (onTrack) control.append(title, byline, seek, timer, previous, toggle, next);
    else control.append(title, seek, previous, toggle, next);
    target.append(control);
    return () => { controller.abort(); control.remove(); };
  }

  window.dimensionMusicPlayer = { prepare, createAudio, visualizer, nowPlaying };
})();

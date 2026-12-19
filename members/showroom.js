(() => {
  const figure = document.querySelector('figure');
  const themes = figure.querySelectorAll('figcaption button');
  themes.forEach(button => button.addEventListener('click', () => {
    figure.dataset.theme = button.getAttribute('aria-label');
    themes.forEach(theme => theme.setAttribute('aria-pressed', String(theme === button)));
  }));

  const { icon } = window.dimensionSocialIcons;
  document.querySelector('.discord').prepend(icon('discord'));
  const socials = figure.querySelectorAll('.socials button');
  const handle = figure.querySelector('output');
  socials.forEach(button => {
    button.append(icon(button.dataset.platform));
    button.addEventListener('click', () => {
      const show = button.getAttribute('aria-expanded') === 'false';
      socials.forEach(item => item.setAttribute('aria-expanded', String(show && item === button)));
      handle.textContent = show ? button.dataset.handle : '';
    });
  });

  const audio = figure.querySelector('audio');
  const play = figure.querySelector('.play');
  const position = figure.querySelector('input');
  const elapsed = figure.querySelector('#elapsed');
  const error = figure.querySelector('[role="alert"]');

  play.addEventListener('click', async () => {
    error.textContent = '';
    if (!audio.paused) return audio.pause();
    try {
      await audio.play();
    } catch (err) {
      if (err.name !== 'AbortError') error.textContent = 'Couldn’t play the track. Try again.';
    }
  });

  function updateButton() {
    play.setAttribute('aria-label', audio.paused ? 'Play Afterglow' : 'Pause Afterglow');
    play.querySelector('path').setAttribute('d', audio.paused
      ? 'M6 4 20 12 6 20Z' : 'M5 4h5v16H5zM14 4h5v16h-5z');
  }
  audio.addEventListener('play', updateButton);
  audio.addEventListener('pause', updateButton);

  function updateTime() {
    position.value = audio.currentTime;
    position.style.setProperty('--progress', position.value / position.max * 100 + '%');
    elapsed.textContent = '0:' + String(Math.floor(audio.currentTime)).padStart(2, '0');
    position.setAttribute('aria-valuetext', elapsed.textContent);
  }
  audio.addEventListener('timeupdate', updateTime);
  position.addEventListener('input', () => {
    audio.currentTime = Number(position.value);
    updateTime();
  });
})();

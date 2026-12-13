(() => {
  const figure = document.querySelector('figure');
  const mesh = document.querySelector('#mesh');
  const themes = [
    ['Solstice', 'Making things after dark.', 'Afterglow', '#bb98ff'],
    ['Lagoon', 'Field recordings from the coast.', 'Low tide', '#67e5cc'],
    ['Ember', 'Film photos and road trips.', 'Golden hour', '#ff996f']
  ];
  for (let i = 0; i < 42; i++) {
    const ring = document.createElementNS(mesh.namespaceURI, 'ellipse');
    ring.setAttribute('rx', 227);
    ring.setAttribute('ry', 90);
    ring.setAttribute('transform', 'rotate(' + i * 3.7 + ') translate(10 0)');
    mesh.append(ring);
  }
  for (let i = 0; i < 23; i++) {
    const bar = document.createElement('i');
    bar.style.height = 4 + 17 * Math.sin(i * 5.2) ** 2 + 'px';
    bar.style.animationDelay = -i / 7 + 's';
    document.querySelector('#wave').append(bar);
  }
  const buttons = figure.querySelectorAll('button');
  buttons.forEach((button, index) => button.onclick = () => {
    const [name, bio, track, color] = themes[index];
    figure.style.setProperty('--tone', color);
    figure.dataset.theme = index;
    figure.querySelector('strong').textContent = name;
    figure.querySelector('#slug').textContent = name.toLowerCase();
    figure.querySelector('#bio').textContent = bio;
    figure.querySelector('#song').textContent = track;
    buttons.forEach(b => b.setAttribute('aria-pressed', String(b === button)));
  });
})();

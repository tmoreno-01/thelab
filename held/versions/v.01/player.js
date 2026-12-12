(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const canvas = $('canvas'), dialog = $('dialog'), play = $('#play'), audio = $('#audio');
  const full = $('#expand'), message = $('#status');
  const base = new URL('.', document.currentScript.src);
  const silver = new Silver(canvas), sound = new ContactSound();
  const palm = new Image();
  palm.onload = () => silver.field.setHand(palm);
  palm.src = new URL('plates/palm.webp', base);
  const fingers = new Map();
  const images = new Map();
  const segments = movements.map((scene, i) => {
    const b = document.createElement('button');
    b.className = 'segment';
    b.title = scene.name;
    b.setAttribute('aria-label', 'Play ' + scene.name);
    b.onclick = () => select(i);
    $('#chapters').append(b);
    return b;
  });
  let current = 0, t = 0, score, then = 0, pending = 0, busy = false;
  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let audible = false, immersive = false, hideTimer, statusTimer;
  const active = () => playing && !document.hidden && !dialog.open;
  const number = n => String(n).padStart(2, '0');
  const toggle = (b, state, name) => {
    b.setAttribute('aria-pressed', state);
    b.setAttribute('aria-label', name);
    b.title = name;
  };
  function notice(text) {
    clearTimeout(statusTimer);
    message.textContent = text;
    statusTimer = setTimeout(() => { message.textContent = ''; }, 3500);
  }
  async function sync() {
    then = 0;
    toggle(play, playing, playing ? 'Pause' : 'Play');
    toggle(audio, audible, audible ? 'Mute sound' : 'Enable sound');
    if (!audible || !active()) return sound.disable();
    try {
      await sound.enable();
      if (score && active() && audible) sound.pulse(score.scene.key, .5, .44);
    } catch {
      audible = false;
      toggle(audio, false, 'Enable sound');
      notice('Sound is unavailable in this browser.');
    }
  }
  function wake() {
    clearTimeout(hideTimer);
    document.body.classList.remove('quiet');
    if (immersive && active()) {
      hideTimer = setTimeout(() => document.body.classList.add('quiet'), 2600);
    }
  }
  function togglePlay() {
    playing = !playing;
    sync();
    wake();
  }
  function imageAt(index) {
    if (!images.has(index)) {
      const img = new Image();
      img.src = new URL('plates/' + movements[index].key + '.webp', base);
      images.set(index, img.decode().then(() => img).catch(() => {
        images.delete(index);
        return null;
      }));
    }
    return images.get(index);
  }
  function paint(dt) {
    silver.render(dt, t);
    segments[current].style.setProperty('--progress', t / score.scene.duration);
  }
  async function select(index, start = 1.95) {
    const id = ++pending;
    busy = true;
    index = (index + movements.length) % movements.length;
    const scene = movements[index], img = await imageAt(index);
    if (pending !== id) return;
    if (!img) {
      busy = false;
      score = null;
      notice('This print could not load. Select a movement to try again.');
      if (playing) setTimeout(() => { if (id === pending) select(index + 1); }, 3000);
      return;
    }
    current = index;
    fingers.clear();
    canvas.setAttribute('aria-label', 'Held. ' + scene.description);
    $('#movement').textContent = scene.name;
    $('#count').innerHTML = '<b>' + number(index + 1) + '</b>  /  ' + number(movements.length);
    segments.forEach((b, i) => {
      if (i === index) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
      b.style.setProperty('--progress', i < index ? 1 : 0);
    });
    score = new Choreography(scene);
    silver.load(scene, img);
    // Enter a manual selection with a trace already forming, even when paused.
    const end = start < 1 ? start : ({ giant: 6, lift: 5.6 })[scene.key] ?? start;
    t = 0;
    while (t < end) {
      const dt = Math.min(.08, end - t);
      t += dt;
      score.step(silver.field, t, dt, null, []);
      if (t > end - 1.8) silver.scatter(dt, t);
    }
    paint(0);
    if (active() && start > 0) sound.pulse(scene.key, .5, .65);
    then = 0;
    busy = false;
    imageAt((index + 1) % movements.length);
  }
  function tick(now) {
    requestAnimationFrame(tick);
    if (!score || busy || !active()) return;
    if (!then) then = now;
    if (now - then < 1000 / 30 - 1) return;
    const dt = Math.min(.12, (now - then) / 1000);
    then = now;
    t += dt;
    if (t >= score.scene.duration) return select(current + 1, .08);
    score.step(silver.field, t, dt, sound, fingers.values());
    paint(dt);
  }

  function fullscreen(on) {
    immersive = on;
    toggle(full, on, on ? 'Exit fullscreen' : 'Enter fullscreen');
    wake();
  }
  full.onclick = async () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (immersive) return fullscreen(false);
    try {
      await document.documentElement.requestFullscreen();
    } catch {
      // iPhones without the Fullscreen API can still hide all the controls.
      fullscreen(true);
    }
  };
  document.addEventListener('fullscreenchange', () => fullscreen(!!document.fullscreenElement));
  document.addEventListener('visibilitychange', () => { fingers.clear(); sync(); wake(); });
  document.addEventListener('pointermove', wake);
  document.addEventListener('pointerdown', wake);
  document.addEventListener('focusin', wake);
  document.addEventListener('keydown', e => {
    wake();
    if (dialog.open || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight') select(current + 1);
    if (e.key === 'ArrowLeft') select(current - 1);
    if (e.code === 'Space' && !e.target.closest('button, a')) { e.preventDefault(); togglePlay(); }
    if (e.key === 'Escape' && immersive && !document.fullscreenElement) fullscreen(false);
    if (e.key === 'f') full.click();
    if (e.key === 'm') audio.click();
  });
  canvas.onpointerdown = e => {
    if (!score || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    const point = silver.point(e);
    fingers.set(e.pointerId, { ...point, last: t });
    silver.touch(point, t);
    sound.pulse(score.scene.key, clamp(point.x), .82);
    paint(0);
  };
  canvas.onpointermove = e => {
    const hand = fingers.get(e.pointerId);
    if (!hand) return;
    Object.assign(hand, silver.point(e));
    if (!playing) {
      silver.field.press(hand.x, hand.y, .16, .7);
      paint(0);
    }
  };
  canvas.onlostpointercapture = e => fingers.delete(e.pointerId);
  play.onclick = togglePlay;
  $('#next').onclick = () => select(current + 1);
  audio.onclick = () => { audible = !audible; sync(); };
  $('#about').onclick = () => { dialog.showModal(); sync(); wake(); };
  $('#close').onclick = () => dialog.close();
  dialog.onclose = () => { sync(); wake(); };
  dialog.onclick = e => {
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
  };
  window.addEventListener('resize', () => {
    silver.resize();
    if (score) paint(0);
  });
  sync();
  select(0, 3.9);
  requestAnimationFrame(tick);
})();

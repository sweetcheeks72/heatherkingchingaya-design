(() => {
  'use strict';
  const root = document.documentElement;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  root.classList.add('js-ready');
  const syncMotion = () => root.classList.toggle('motion-ready', !reduced.matches);
  syncMotion(); reduced.addEventListener('change', syncMotion);
  const syncHidden = () => root.classList.toggle('document-hidden', document.hidden);
  syncHidden(); document.addEventListener('visibilitychange', syncHidden);

  // Enlarged text can give the menu a second line; places a link leads to must still stop below it.
  const header = document.querySelector('.site-header');
  new ResizeObserver(() => { root.style.scrollPaddingTop = `${header.offsetHeight + 16}px`; }).observe(header);

  // Native fragment navigation stays available without JavaScript; enhance its keyboard focus.
  const focusHashTarget = () => {
    const target = document.getElementById(location.hash.slice(1));
    if (target && target.matches('main, main section')) {
      target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    }
  };
  focusHashTarget();
  window.addEventListener('hashchange', focusHashTarget);


  // Visitors from the Instagram and TikTok links pages keep that mark on the way to the form (links.js, inquiry.js).
  const from = new URLSearchParams(location.search).get('from');
  if (['Instagram', 'TikTok'].includes(from)) document.querySelectorAll('a[href="start-a-project.html"]').forEach((a) => { a.href = `start-a-project.html?from=${from}`; });

  // Scene people: the page carries only each actor's rest pose. The remaining frames (data-segment) are requested once
  // the page has loaded or the scene is near, and never under reduced motion or data saving, where the rest pose stays.
  const sceneLoads = new WeakMap();
  const canPlay = () => !reduced.matches && !navigator.connection?.saveData;
  const settled = (image) => new Promise((resolve, reject) => {
    image.addEventListener('load', resolve, { once: true }); image.addEventListener('error', reject, { once: true });
  });
  const onScreen = (element) => { const box = element.getBoundingClientRect(); return box.bottom > 0 && box.top < innerHeight; };
  const fade = (overlay, from, to, wait = 0) => overlay.animate([{ opacity: from }, { opacity: to }], { duration: 600, delay: wait, easing: 'ease' }).finished;
  function loadScene(overlay) {
    if (!sceneLoads.has(overlay)) {
      const loaded = overlay.classList.contains('scene-loaded');
      const segments = loaded ? [] : [...overlay.querySelectorAll('image[data-segment]')];
      const rests = loaded ? [] : [...overlay.querySelectorAll('.actor-strip:not([data-segment])')];
      const frames = segments.map((image) => { const done = settled(image); image.setAttribute('href', image.dataset.segment); return done; });
      // The rest pose loads with the page, so its own events may be long gone; a second request (normally cached) tells.
      const restCopies = rests.map((image) => { const copy = new Image(); const done = settled(copy); copy.src = image.getAttribute('href'); return done; });
      sceneLoads.set(overlay, Promise.all([...frames, ...restCopies]).then(async () => {
        // Someone already looking sees the seated people fade over to the start of their walk, not jump.
        if (!loaded && onScreen(overlay)) await fade(overlay, 1, 0);
        overlay.classList.add('scene-loaded');
        // Repairs a rest pose whose first request failed; unseen, because the actors now stand on their first frame.
        rests.forEach((image) => image.setAttribute('href', image.getAttribute('href')));
      }, (failure) => {
        // Keep the rest pose and allow another attempt the next time the scene comes near.
        sceneLoads.delete(overlay); segments.forEach((image) => image.removeAttribute('href')); throw failure;
      }));
    }
    return sceneLoads.get(overlay);
  }
  // The people walk to their chairs, sit for a while, and begin again, for as long as the scene is on screen.
  const SEATED = 3200, takes = new WeakMap();
  function startScene(overlay) {
    if (!canPlay() || takes.has(overlay)) return;
    const take = {}, current = () => takes.get(overlay) === take && canPlay();
    takes.set(overlay, take);
    (async () => {
      const late = !overlay.classList.contains('scene-loaded');
      await loadScene(overlay);
      for (let round = 0; current(); round++) {
        overlay.classList.remove('scene-active'); overlay.getBoundingClientRect(); overlay.classList.add('scene-active');
        const walk = overlay.getAnimations({ subtree: true }).filter(({ animationName }) => animationName);
        if (round || late) fade(overlay, 0, 1).catch(() => {});
        await Promise.all(walk.map(({ finished }) => finished));
        if (current()) await fade(overlay, 1, 0, SEATED);
      }
    })().catch(() => {}).then(() => { if (takes.get(overlay) === take) takes.delete(overlay); });
  }
  // Out of sight the people go back to the start, so the walk begins whenever the scene is scrolled to.
  function resetScene(overlay) {
    takes.delete(overlay); overlay.classList.remove('scene-active');
    overlay.getAnimations().forEach((animation) => animation.cancel());
  }

  // Reveal only after an observer exists; content stays readable without JS.
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(({ target, isIntersecting }) => {
        if (isIntersecting) { target.classList.add('is-visible'); observer.unobserve(target); }
      });
    }, { threshold: 0.08 });
    document.querySelectorAll('.featured-studies .study').forEach((study) => {
      study.classList.add('reveal'); observer.observe(study);
    });

    // Scene people: the walk starts once the people themselves are on screen, not when the top edge of the picture
    // appears. Hidden pages and covered scenes pause it.
    const steps = Array.from({ length: 51 }, (_, i) => i / 50);
    const inPlace = (...elements) => elements.every((element) => {
      const box = element.getBoundingClientRect(), middle = box.top + box.height / 2;
      return middle > innerHeight * .1 && middle < innerHeight * .86;
    });
    const sceneObserver = new IntersectionObserver((entries) => {
      entries.forEach(({ target, isIntersecting }) => {
        if (isIntersecting && inPlace(...target.querySelectorAll('.actor-sprite'))) startScene(target);
        if (!isIntersecting) resetScene(target);
        target.classList.toggle('scene-paused', !isIntersecting);
      });
    }, { threshold: steps });
    // After everything the first view needs, or one screen ahead of a reader who is faster than that, so the frames
    // are normally ready before the scene is seen.
    const prepareScene = (overlay) => { if (canPlay()) loadScene(overlay).catch(() => {}); };
    const approachObserver = new IntersectionObserver((entries) => {
      entries.forEach(({ target, isIntersecting }) => { if (isIntersecting) prepareScene(target); });
    }, { rootMargin: '100% 0px' });
    const overlays = document.querySelectorAll('.hero-image-stage .scene-overlay, .study-image .scene-overlay');
    const observeScenes = () => [approachObserver, sceneObserver].forEach((observer) => overlays.forEach((overlay) => {
      observer.unobserve(overlay); observer.observe(overlay);
    }));
    observeScenes();
    if (document.readyState === 'complete') overlays.forEach(prepareScene);
    else window.addEventListener('load', () => overlays.forEach(prepareScene), { once: true });
    reduced.addEventListener('change', observeScenes);

    // The heron of the drawing flies in from the right edge and settles into its own place, each time the drawing is
    // scrolled to. Places are pixels of the 1541 x 924 drawing. The drawing itself always holds the heron; it is covered
    // only while the heron is on its way.
    const mural = document.querySelector('.kc-mural');
    const flight = (() => {
      const WIDE = 1541, CELL = 400, REST = [1100, 600], BEAT = 20, LAND = 13, COLS = 6, BEATS = 5, PACE = 31, LANDING = .75;
      const section = mural.closest('section'), picture = mural.querySelector('img');
      const make = (name) => { const el = document.createElement('div'); el.className = name; el.setAttribute('aria-hidden', 'true'); return el; };
      const clear = make('kc-heron-clear'), layer = make('kc-flight'), bird = make('kc-heron'); layer.append(bird);
      const flown = BEATS * BEAT / PACE, length = flown + LANDING, clamp = (x) => Math.min(1, Math.max(0, x)), ease = (x) => x * x * (3 - 2 * x);
      const files = ['assets/brief/heron-flight.webp', 'assets/brief/heron-clear.webp'];
      let loading, loaded = false, state = 'landed', clock = 0, before = 0, request = 0, near = false;
      // Positions at even times: in from the right, a long glide down, and a small rise into place.
      const route = (right) => { const at = (k) => right + (REST[0] - right) * k;
        return [[right, 330, 1.45], [at(.27), 290, 1.36], [at(.53), 385, 1.25], [at(.76), 480, 1.13], [at(.93), 598, 1.04], [...REST, 1]]; };
      const along = (points, time) => {
        const t = clamp(time) * (points.length - 1), i = Math.min(points.length - 2, Math.floor(t)), f = t - i, last = points.length - 1;
        const [a, b, c, d] = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(last, i + 2)]];
        return b.map((_, k) => .5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f ** 3));
      };
      function draw() {
        const own = section.getBoundingClientRect(), box = mural.getBoundingClientRect(), unit = box.width / WIDE;
        const points = route((own.right - box.left) / unit + 300), t = clock / length, [x, y, size] = along(points, t), [x2, y2] = along(points, t + .01);
        const tilt = Math.max(-14, Math.min(14, Math.atan2(y2 - y, Math.abs(x2 - x) + 6) * 36)) * (1 - ease(clamp((t - .72) / .28)));
        const frame = clock < flown ? 1 + Math.floor(clock * PACE) % BEAT : clock < length ? 1 + BEAT + Math.min(LAND - 1, Math.floor((clock - flown) / LANDING * LAND)) : 0;
        bird.style.width = `${CELL * unit}px`;
        bird.style.backgroundPosition = `${frame % COLS * 100 / (COLS - 1)}% ${Math.floor(frame / COLS) * 100 / (COLS - 1)}%`;
        bird.style.transform = `translate(${(x - CELL / 2) * unit + box.left - own.left}px,${(y - CELL / 2) * unit + box.top - own.top}px) scale(${size}) rotate(${-tilt}deg)`;
        bird.style.visibility = 'visible';
      }
      function tick(now) {
        request = 0; if (state !== 'flying') return;
        clock += Math.min(.05, (now - before) / 1000); before = now;
        if (clock >= length + .05) return land();
        draw(); request = requestAnimationFrame(tick);
      }
      const go = () => { if (!request) { before = performance.now(); request = requestAnimationFrame(tick); } };
      const stop = () => { cancelAnimationFrame(request); request = 0; };
      const remove = () => { clear.remove(); layer.remove(); };
      function land() { state = 'landed'; clock = length; draw(); clear.style.opacity = bird.style.opacity = 0; setTimeout(() => { if (state === 'landed') remove(); }, 400); }
      function ready() {
        if (!loaded || state !== 'landed' || !canPlay()) return;
        state = 'away'; clock = 0; bird.style.opacity = ''; bird.style.visibility = 'hidden'; clear.style.opacity = near ? 0 : '';
        mural.append(clear); section.append(layer);
        if (near) { clear.getBoundingClientRect(); clear.style.opacity = ''; see(true); }
      }
      function see(visible) {
        near = visible;
        if (!visible) { stop(); state = 'landed'; ready(); return; }
        const box = mural.getBoundingClientRect(), place = { getBoundingClientRect: () => ({ top: box.top + box.height * .46, height: box.height * .33 }) };
        if (state === 'away' && inPlace(place)) state = 'flying';
        if (state === 'flying') go();
      }
      return {
        see,
        load() {
          if (!canPlay() || loading) return;
          picture.loading = 'eager';
          const images = files.map((src) => { const image = new Image(); image.src = src; return image; });
          loading = Promise.all([picture, ...images].map((image) => image.decode())).then(() => { loaded = true; ready(); }, () => { loading = undefined; });
        },
        still() { if (canPlay()) { this.load(); return; } stop(); state = 'landed'; remove(); },
      };
    })();
    new IntersectionObserver((entries) => { const { isIntersecting } = entries[entries.length - 1]; flight.see(isIntersecting); }, { threshold: steps }).observe(mural);
    new IntersectionObserver((entries) => { if (entries.some(({ isIntersecting }) => isIntersecting)) flight.load(); }, { rootMargin: '150% 0px' }).observe(mural);
    if (document.readyState === 'complete') flight.load(); else window.addEventListener('load', () => flight.load(), { once: true });
    reduced.addEventListener('change', () => flight.still());

    // The opening: the whole photograph stands there; the letters are traced with a knife line, and the spare photo around
    // them falls out piece by piece, so the letters are what is left of the picture. It plays with the page and again
    // whenever a reader scrolls back up. Measures are units of the heading's 1800 wide drawing.
    const opening = document.querySelector('.kc-cafe-stage');
    const cutting = (() => {
      const WIDE = 1800, STRIP = 158, WAIT = .9, TRACE = .6, STEP = .1, FALL = 1.35;
      const photo = opening.querySelector('img'), heading = opening.querySelector('.kc-photo-cutout');
      const letters = [...heading.querySelectorAll('defs path')].map((path) => {
        const box = path.getBBox();
        return { shape: new Path2D(path.getAttribute('d')), long: path.getTotalLength(), middle: box.x + box.width / 2 };
      });
      const edges = [0, ...letters.map(({ middle }) => middle), WIDE], canvas = document.createElement('canvas'), pen = canvas.getContext('2d');
      canvas.className = 'kc-cutting'; canvas.setAttribute('aria-hidden', 'true');
      const clamp = (x) => Math.min(1, Math.max(0, x)), released = (i) => WAIT + TRACE + Math.min(i, letters.length - 1) * STEP;
      const end = released(letters.length) + FALL + .1;
      let width = 0, unit = 1, paper, pieces = [], clock = 0, before = 0, request = 0, state = 'waiting';
      const sheet = (w, h, paint) => { const c = document.createElement('canvas'); c.width = Math.ceil(w * unit); c.height = Math.ceil(h * unit); const p = c.getContext('2d'); p.scale(unit, unit); paint(p); return c; };
      const without = (p) => { p.globalCompositeOperation = 'destination-out'; letters.forEach(({ shape }) => p.fill(shape)); };
      function build() {
        const box = opening.getBoundingClientRect(), tall = box.height / box.width * WIDE;
        width = box.width; canvas.width = Math.round(width * Math.min(2, devicePixelRatio)); unit = canvas.width / WIDE; canvas.height = Math.round(tall * unit);
        // The photo exactly as the page shows it (object-fit: cover).
        const size = Math.max(WIDE / photo.naturalWidth, tall / photo.naturalHeight), [px, py] = getComputedStyle(photo).objectPosition.split(' ').map((v) => parseFloat(v) / 100);
        const w = photo.naturalWidth * size, h = photo.naturalHeight * size;
        paper = sheet(WIDE, STRIP, (p) => { p.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim(); p.fillRect(0, 0, WIDE, STRIP); without(p); });
        const spare = sheet(WIDE, STRIP, (p) => { p.drawImage(photo, (WIDE - w) * px, (tall - h) * py, w, h); without(p); });
        pieces = edges.slice(1).map((right, i) => {
          const left = edges[i], cut = (dark) => sheet(right - left, STRIP, (p) => { p.drawImage(spare, -left, 0, spare.width / unit, spare.height / unit); if (dark) { p.globalCompositeOperation = 'source-in'; p.fillRect(0, 0, WIDE, STRIP); } });
          return { left, wide: right - left, photo: cut(false), shade: cut(true), turn: (i % 2 ? -1 : 1) * (.18 + i * 37 % 23 / 70), drift: (i * 53 % 7 - 3) * 12, from: released(i) };
        });
      }
      function draw() {
        pen.setTransform(1, 0, 0, 1, 0, 0); pen.clearRect(0, 0, canvas.width, canvas.height); pen.setTransform(unit, 0, 0, unit, 0, 0);
        const out = pieces.filter(({ from }) => clock > from), open = out.length ? out.at(-1).left + out.at(-1).wide : 0;
        if (open) { const px = Math.round(open * unit); pen.drawImage(paper, 0, 0, px, paper.height, 0, 0, px / unit, paper.height / unit); }
        // The knife line is a slit through which the paper shows.
        pen.save(); pen.beginPath(); pen.rect(open, 0, WIDE, STRIP); pen.clip(); pen.strokeStyle = '#fbfff1'; pen.lineWidth = width < 700 ? 4.5 : 2.6;
        letters.forEach(({ shape, long }, i) => {
          const done = clamp((clock - WAIT - i * STEP) / TRACE); if (!done) return;
          pen.setLineDash([long * done, long]); pen.stroke(shape);
        });
        pen.restore();
        for (const { left, wide, photo: image, shade, turn, drift, from } of out) {
          const t = (clock - from) / FALL; if (t >= 1) continue;
          const lift = clamp(t / .28), drop = clamp((t - .2) / .8) ** 2, rise = lift * lift * (3 - 2 * lift);
          pen.save(); pen.translate(left + wide / 2 + drift * drop, STRIP / 2 - 5 * rise + 520 * drop); pen.rotate(turn * (.12 * rise + drop)); pen.scale(1 + .05 * rise, 1 + .05 * rise);
          const gone = 1 - clamp((t - .72) / .28);
          pen.globalAlpha = .34 * rise * gone; pen.drawImage(shade, -wide / 2 + 5 * rise + 8 * drop, -STRIP / 2 + 9 * rise + 12 * drop, shade.width / unit, shade.height / unit);
          pen.globalAlpha = gone; pen.drawImage(image, -wide / 2, -STRIP / 2, image.width / unit, image.height / unit); pen.restore();
        }
      }
      const finish = () => { state = 'done'; cancelAnimationFrame(request); request = 0; clearTimeout(opening.rescue); opening.classList.remove('is-whole'); canvas.remove(); pieces = []; };
      function tick(now) {
        request = 0; clock += Math.min(.05, (now - before) / 1000); before = now;
        if (clock >= end) return finish();
        if (Math.abs(opening.clientWidth - width) > 1) build();
        draw(); request = requestAnimationFrame(tick);
      }
      return {
        finish,
        play() {
          if (reduced.matches || state !== 'waiting') return;
          state = 'playing';
          photo.decode().then(() => {
            if (state !== 'playing') return;
            clearTimeout(opening.rescue); clock = 0; opening.classList.add('is-whole'); build(); draw(); heading.after(canvas);
            before = performance.now(); request = requestAnimationFrame(tick);
          }).catch(finish);
        },
        reset() { if (reduced.matches) return; finish(); opening.classList.add('is-whole'); state = 'waiting'; },
      };
    })();
    new IntersectionObserver((entries) => {
      const { isIntersecting, intersectionRatio } = entries[entries.length - 1];
      if (!isIntersecting) cutting.reset(); else if (intersectionRatio >= .4 && opening.getBoundingClientRect().top > -opening.offsetHeight * .35) cutting.play();
    }, { threshold: [0, .4, .5, .6, .7, .8, .9, 1] }).observe(opening);
    reduced.addEventListener('change', () => { if (reduced.matches) cutting.finish(); });
  }

  // Image viewer: shows the title only; the image keeps its descriptive alt text.
  const dialog = document.querySelector('#study-viewer');
  const links = [...document.querySelectorAll('[data-lightbox]')];
  const viewerImage = document.querySelector('#viewer-image');
  const viewerTitle = document.querySelector('#viewer-title');
  const viewerCount = document.querySelector('#viewer-count');
  const viewerStage = document.querySelector('.viewer-stage');
  let activeIndex = 0;
  let opener;
  const clearViewerScene = () => viewerStage?.querySelectorAll('.scene-overlay').forEach((el) => el.remove());
  function showStudy(index) {
    activeIndex = (index + links.length) % links.length;
    const link = links[activeIndex];
    viewerImage.src = link.getAttribute('href'); viewerImage.alt = link.querySelector('img').alt;
    viewerTitle.textContent = link.dataset.title;
    viewerCount.textContent = `${activeIndex + 1} / ${links.length}`;
    // The enlarged view shows the same people: a trusted DOM clone of this study's generated overlay (never markup
    // built from input) sits over #viewer-image in .viewer-stage; both letterbox identically (object-fit: contain and
    // xMidYMid meet on the same box). Its ids are re-prefixed so clip paths never collide with the gallery copy, and
    // opening or changing the image is an explicit request to watch the scene, so the fresh clone replays it once.
    clearViewerScene();
    const scene = link.querySelector('svg.scene-overlay');
    if (scene && viewerStage) {
      const copy = scene.cloneNode(true);
      copy.classList.remove('scene-active', 'scene-paused');
      copy.classList.add('viewer-scene');
      copy.setAttribute('preserveAspectRatio','xMidYMid meet');
      copy.querySelectorAll('[id]').forEach((el) => { el.id = `viewer-${el.id.replace(/^(?:gallery|hero)-/, '')}`; });
      copy.querySelectorAll('[clip-path]').forEach((el) => {
        const ref = el.getAttribute('clip-path').match(/^url\(#(?:gallery|hero)-([\w-]+)\)$/);
        if (ref) el.setAttribute('clip-path', `url(#viewer-${ref[1]})`);
      });
      // A copy of a scene that is still loading must request its own frames to know when they have arrived.
      if (!copy.classList.contains('scene-loaded')) copy.querySelectorAll('image[data-segment]').forEach((image) => image.removeAttribute('href'));
      viewerStage.append(copy);
      startScene(copy);
    }
  }
  if (typeof dialog.showModal === 'function') {
    links.forEach((link, index) => link.addEventListener('click', (event) => {
      event.preventDefault(); opener = link; showStudy(index); dialog.showModal(); document.body.classList.add('viewer-open');
    }));
    document.querySelector('.viewer-close').addEventListener('click', () => dialog.close());
    document.querySelector('#viewer-prev').addEventListener('click', () => showStudy(activeIndex - 1));
    document.querySelector('#viewer-next').addEventListener('click', () => showStudy(activeIndex + 1));
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); showStudy(activeIndex + (event.key === 'ArrowRight' ? 1 : -1)); }
    });
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
    });
    // Closing removes the viewer's clone (its animations stop with it); the gallery overlay keeps its own finished state.
    dialog.addEventListener('close', () => { clearViewerScene(); document.body.classList.remove('viewer-open'); opener?.focus({ preventScroll: true }); });
  }

})();

(()=>{const track=document.querySelector('#kc-gallery-track'),reduced=matchMedia('(prefers-reduced-motion: reduce)'),dialog=document.querySelector('#study-viewer');let focus=false,visible=false,heroVisible=false,last=0,x=0;
const originals=[...track.children];for(const [i,el] of originals.entries()){const copy=el.cloneNode(true);copy.classList.remove('reveal');copy.classList.add('is-visible');copy.setAttribute('aria-hidden','true');copy.dataset.clone='true';copy.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'));copy.querySelectorAll('svg.scene-overlay').forEach(n=>n.remove());copy.querySelectorAll('a').forEach(a=>{a.tabIndex=-1;a.removeAttribute('data-lightbox');a.addEventListener('click',e=>{e.preventDefault();originals[i].querySelector('a').click()})});track.append(copy)}
// The gallery keeps circling, also under a mouse, until a photo is opened. It waits only while a finger holds or swipes it
// and while the Tab key has brought the focus into it.
let resume=0,touching=false,following=false,swipe='',startX=0,startY=0;const held=e=>[...e.touches].some(finger=>track.contains(finger.target));
track.addEventListener('touchstart',e=>{following=touching=true;swipe='';startX=e.touches[0].clientX;startY=e.touches[0].clientY},{passive:true});
// A finger that starts on a photo but scrolls the page up or down does not concern the gallery, which keeps moving.
track.addEventListener('touchmove',e=>{if(swipe)return;const dx=Math.abs(e.touches[0].clientX-startX),dy=Math.abs(e.touches[0].clientY-startY);if(Math.max(dx,dy)<6)return;swipe=dy>dx?'page':'gallery';if(swipe==='page'){following=touching=false;resume=0}},{passive:true});
for(const type of ['touchend','touchcancel'])track.addEventListener(type,e=>{if(swipe==='page'){if(!e.touches.length)swipe='';return}following=true;touching=held(e)},{passive:true});
// Gentle sideways scrolling on a trackpad moves too little per frame to be noticed below.
track.addEventListener('wheel',e=>{if(Math.abs(e.deltaX)>Math.abs(e.deltaY)){following=true;resume=performance.now()+1200}},{passive:true});
let keyboard=true;addEventListener('keydown',e=>{if(e.key==='Tab')keyboard=true},true);addEventListener('pointerdown',()=>keyboard=focus=false,true);
track.addEventListener('focusin',e=>{focus=keyboard;if(focus)following=true;if(focus)e.target.scrollIntoView({block:'nearest',inline:'nearest'})});track.addEventListener('focusout',()=>focus=false);
// Several reports can arrive together on a busy phone; the last one is how things are now.
new IntersectionObserver(e=>visible=e.at(-1).isIntersecting).observe(track);new IntersectionObserver(e=>heroVisible=e.at(-1).isIntersecting).observe(document.querySelector('.kc-breeze'));
const leaf=document.querySelector('#kc-leaf-wind feDisplacementMap'),water=document.querySelector('#kc-water-wind feDisplacementMap'),noise=document.querySelector('#kc-water-wind feTurbulence');let phase=0;function frame(t){const dt=Math.min((t-last)/1000,.05);last=t;const run=!reduced.matches&&!document.hidden&&!dialog.open;if(run&&visible){const at=track.scrollLeft,span=track.children[originals.length].offsetLeft-track.firstElementChild.offsetLeft,off=Math.abs(at-x);
// Browsers on iPhone and iPad can report where the track was a moment ago. Such a small lag (also across the jump back to
// the start) is not a swipe; without a touch, only a clear move is.
if(Math.min(off,Math.abs(off-span))>24)following=true;
// Someone is swiping, or the swipe is still gliding: follow it, then carry on from there.
if(following&&off>2){x=at;resume=t+1200}else if(!focus&&!touching&&t>resume){following=false;x+=dt*span/originals.length*.13;if(x>=span)x-=span;track.scrollLeft=x;}}if(run&&heroVisible){phase+=dt;leaf.setAttribute('scale',String(7+Math.sin(phase*1.1)*3));water.setAttribute('scale',String(4+Math.sin(phase*1.3)*1.7));document.querySelector('#kc-leaf-wind feTurbulence').setAttribute('baseFrequency',`.018 ${.025+Math.sin(phase*.55)*.003}`);noise.setAttribute('baseFrequency',`.045 ${.09+Math.sin(phase*.6)*.009}`)}requestAnimationFrame(frame)}requestAnimationFrame(frame);
})();

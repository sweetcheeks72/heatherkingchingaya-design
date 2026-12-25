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
  // People already seen at rest must not jump to the start of their walk, so the switch waits until nobody can see it.
  const outOfSight = (overlay) => new Promise((resolve) => {
    const watcher = new IntersectionObserver((entries) => {
      if (!entries[entries.length - 1].isIntersecting) { watcher.disconnect(); resolve(); }
    });
    watcher.observe(overlay);
  });
  function loadScene(overlay) {
    if (!sceneLoads.has(overlay)) {
      const loaded = overlay.classList.contains('scene-loaded');
      const segments = loaded ? [] : [...overlay.querySelectorAll('image[data-segment]')];
      const rests = loaded ? [] : [...overlay.querySelectorAll('.actor-strip:not([data-segment])')];
      const frames = segments.map((image) => { const done = settled(image); image.setAttribute('href', image.dataset.segment); return done; });
      // The rest pose loads with the page, so its own events may be long gone; a second request (normally cached) tells.
      const restCopies = rests.map((image) => { const copy = new Image(); const done = settled(copy); copy.src = image.getAttribute('href'); return done; });
      sceneLoads.set(overlay, Promise.all([...frames, ...restCopies]).then(() => loaded || outOfSight(overlay)).then(() => {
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
  function startScene(overlay) {
    if (canPlay()) loadScene(overlay).then(() => overlay.classList.add('scene-active'), () => {});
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

    // Scene people (hero and every gallery study): each generated overlay plays its single sequence once, the first
    // time it actually intersects the viewport (not on entry or on a timer), so a reader who scrolls down later still
    // sees it. Keep observing so an offscreen take pauses and resumes in place; scene-active is never removed,
    // so returning to a finished scene holds its final pose. Hidden pages and covered gallery scenes pause too.
    const sceneObserver = new IntersectionObserver((entries) => {
      entries.forEach(({ target, isIntersecting }) => {
        if (isIntersecting) startScene(target);
        target.classList.toggle('scene-paused', !isIntersecting);
      });
    }, { threshold: 0.15 });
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
let resume=0,touching=false,following=false;for(const type of ['touchstart','touchend','touchcancel'])track.addEventListener(type,e=>{following=true;touching=[...e.touches].some(finger=>track.contains(finger.target))},{passive:true});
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

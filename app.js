(() => {
  'use strict';
  const root = document.documentElement;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  root.classList.add('js-ready');
  const syncMotion = () => root.classList.toggle('motion-ready', !reduced.matches);
  syncMotion(); reduced.addEventListener('change', syncMotion);
  const syncHidden = () => root.classList.toggle('document-hidden', document.hidden);
  syncHidden(); document.addEventListener('visibilitychange', syncHidden);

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

  const menu = document.querySelector('.menu-button');
  const nav = document.querySelector('#site-nav');
  menu.hidden = false;
  const setMenu = (open) => {
    menu.setAttribute('aria-expanded', String(open)); nav.classList.toggle('is-open', open);
    menu.innerHTML = open ? 'Close <span aria-hidden="true">−</span>' : 'Menu <span aria-hidden="true">+</span>';
  };
  menu.addEventListener('click', () => setMenu(menu.getAttribute('aria-expanded') !== 'true'));
  nav.addEventListener('click', (event) => { if (event.target.closest('a')) setMenu(false); });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') { setMenu(false); menu.focus(); }
  });
  window.matchMedia('(min-width: 801px)').addEventListener('change', () => setMenu(false));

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
        if (isIntersecting) { target.classList.add('scene-active'); }
        target.classList.toggle('scene-paused', !isIntersecting);
      });
    }, { threshold: 0.15 });
    document.querySelectorAll('.hero-image-stage .scene-overlay, .study-image .scene-overlay').forEach((overlay) => sceneObserver.observe(overlay));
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
      viewerStage.append(copy);
      copy.classList.add('scene-active');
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

  const form = document.querySelector('#inquiry-form');
  const fields = document.querySelector('#form-fields');
  const review = document.querySelector('#review-panel');
  const confirmation = document.querySelector('#confirmation-panel');
  const error = document.querySelector('#form-error');
  const summary = document.querySelector('#review-summary');
  const clearInvalid = () => form.querySelectorAll('[aria-invalid]').forEach((el) => { el.removeAttribute('aria-invalid'); el.removeAttribute('aria-errormessage'); });
  function validate() {
    clearInvalid();
    const rules = [
      [form.querySelector('[name="projectType"]'), () => !!form.querySelector('[name="projectType"]:checked'), 'Choose a project type.'],
      [form.querySelector('#name'), () => !!form.querySelector('#name').value.trim(), 'Enter your name.'],
      [form.querySelector('#email'), () => form.querySelector('#email').checkValidity(), 'Enter a valid email address.']
    ];
    for (const [field, valid, message] of rules) {
      if (!valid()) { error.textContent = message; error.hidden = false; field.setAttribute('aria-invalid', 'true'); field.setAttribute('aria-errormessage', 'form-error'); field.focus(); return false; }
    }
    error.hidden = true; error.textContent = ''; return true;
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault(); if (!validate()) return;
    const values = new FormData(form);
    const items = [
      ['Project type', values.get('projectType')], ['Support', values.getAll('services').join(', ') || 'Not specified'],
      ['Name', String(values.get('name')).trim()], ['Email', String(values.get('email')).trim()],
      ['Project location', values.get('location') || 'Not specified'], ['Space notes', values.get('details') || 'Not specified']
    ];
    summary.replaceChildren();
    items.forEach(([label, value]) => {
      const row = document.createElement('div'); const dt = document.createElement('dt'); const dd = document.createElement('dd');
      dt.textContent = label; dd.textContent = value; row.append(dt, dd); summary.append(row);
    });
    fields.hidden = true; review.hidden = false; review.focus();
  });
  document.querySelector('#edit-inquiry').addEventListener('click', () => { review.hidden = true; fields.hidden = false; form.querySelector('#name').focus(); });
  document.querySelector('#confirm-inquiry').addEventListener('click', () => { review.hidden = true; confirmation.hidden = false; confirmation.focus(); });
  document.querySelector('#start-over').addEventListener('click', () => { form.reset(); clearInvalid(); error.hidden = true; confirmation.hidden = true; fields.hidden = false; form.querySelector('[name="projectType"]').focus(); });
  fields.disabled = false;
})();




(() => {
 const track=document.querySelector('#kc-gallery-track'), gallery=document.querySelector('#projects'), prev=document.querySelector('#kc-gallery-prev'), next=document.querySelector('#kc-gallery-next'), toggle=document.querySelector('#kc-gallery-toggle'), status=document.querySelector('#kc-gallery-status'), reduced=matchMedia('(prefers-reduced-motion: reduce)'), dialog=document.querySelector('#study-viewer');
 let timer=null,visible=false,hovering=false,userPaused=false;
 const step=()=>track.firstElementChild.getBoundingClientRect().width+parseFloat(getComputedStyle(track).gap);
 function state(){const first=Math.round(track.scrollLeft/step()),count=Math.max(1,Math.floor((track.clientWidth+parseFloat(getComputedStyle(track).gap))/step()+.01));prev.disabled=track.scrollLeft<2;next.disabled=track.scrollLeft>=track.scrollWidth-track.clientWidth-2;status.textContent=`Images ${first+1}–${Math.min(track.children.length,first+count)} of ${track.children.length}`;}
 function move(direction){track.scrollBy({left:direction*step(),behavior:reduced.matches?'instant':'smooth'});}
 function sync(){clearTimeout(timer);timer=null;toggle.disabled=reduced.matches;toggle.textContent=reduced.matches?'Autoplay off':userPaused?'Play slideshow':'Pause slideshow';const running=!reduced.matches&&!userPaused&&!hovering&&visible&&!document.hidden&&!dialog.open;status.setAttribute('aria-live',running?'off':'polite');if(running)timer=setTimeout(()=>{const end=track.scrollLeft>=track.scrollWidth-track.clientWidth-2;if(end)track.scrollTo({left:0,behavior:'instant'});else move(1);sync();},4500);}
 prev.addEventListener('click',()=>{userPaused=true;move(-1);sync()});next.addEventListener('click',()=>{userPaused=true;move(1);sync()});toggle.hidden=false;toggle.addEventListener('click',()=>{userPaused=!userPaused;sync()});
 gallery.addEventListener('mouseenter',()=>{hovering=true;sync()});gallery.addEventListener('mouseleave',()=>{hovering=false;sync()});gallery.addEventListener('focusin',e=>{if(e.target!==toggle){userPaused=true;sync()}});track.addEventListener('pointerdown',()=>{userPaused=true;sync()});track.addEventListener('scroll',state,{passive:true});window.addEventListener('resize',state);document.addEventListener('visibilitychange',sync);reduced.addEventListener('change',sync);new MutationObserver(sync).observe(dialog,{attributes:true,attributeFilter:['open']});new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;sync()},{threshold:.25}).observe(track);state();sync();
 const pool=document.querySelector('.kc-pool'),waterToggle=document.querySelector('#kc-water-toggle');let waterPaused=false;
 function waterState(){pool.classList.toggle('is-paused',waterPaused||reduced.matches);waterToggle.disabled=reduced.matches;waterToggle.textContent=reduced.matches?'Still water':waterPaused?'Play water':'Pause water';}waterToggle.hidden=false;waterToggle.addEventListener('click',()=>{waterPaused=!waterPaused;waterState()});reduced.addEventListener('change',waterState);new IntersectionObserver(e=>pool.classList.toggle('is-visible',e[0].isIntersecting),{threshold:.1}).observe(pool);waterState();
})();

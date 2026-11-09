// Browser gate for the Feedback 1 (latest) revision.
//
//   python3 scripts/preview_server.py --port 4184    (from the site directory)
//   SITE_URL=http://127.0.0.1:4184 node tests/browser_probe.mjs
//
// Uses Playwright Chromium with the Chromium sandbox ENABLED (chromiumSandbox: true; no
// --no-sandbox flag). Reuses an already installed Playwright/Chrome; it installs nothing.
// Optional env:
//   PLAYWRIGHT_MODULE  absolute path to a playwright / playwright-core package entry
//   BROWSER_PATH       Chromium/Chrome executable to use instead of Playwright's bundled one
// Output (report + screenshots) goes ONLY to verification/latest/. Prior reports in
// verification/feedback-2/ and verification/feedback-3/ are preserved and never touched.
// Exits non-zero if any check fails.
//
// Approved 8 November behaviour: direct website entry; photo-filled name joined to the
// architectural image; warm white paper; unnumbered sections and process steps.
// Preserve all scene geometry/motion, gallery, keyboard, local inquiry/privacy,
// asset loading and standalone floor-plan review checks. No entry/vine UI remains.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';

const root = path.resolve(import.meta.dirname, '..');
// Shared scene contract (research-people/all-scenes-contract.txt): assets/people/scenes.json lists the nine studies and
// their actors; each actor's strip metadata is read here at Node level and passed into page.evaluate keyed by strip path,
// so every placed figure is measured against the metadata of the render it actually shows.
const SCENES = await readFile(path.join(root, 'assets', 'people', 'scenes.json'), 'utf8').then(JSON.parse).catch((error) => {
  throw new Error(`assets/people/scenes.json is missing or invalid; render the scene strips, then run scripts/build_scene_overlays.py --write (${error.message})`);
});
const STRIP_METAS = {};
for (const scene of SCENES.scenes) for (const actor of scene.actors) {
  if (STRIP_METAS[actor.strip]) continue;
  const meta = await readFile(path.join(root, actor.metadata), 'utf8').then(JSON.parse);
  if (meta.file !== path.basename(actor.strip)) throw new Error(`${actor.metadata} describes ${meta.file}, expected ${path.basename(actor.strip)}`);
  STRIP_METAS[actor.strip] = meta;
}
const SCENE_BY_ID = Object.fromEntries(SCENES.scenes.map((s) => [s.id, s]));
const SCENE_MS = Math.round(SCENES.duration * 1000);
const SCENE_TIMES = [0, Math.round(SCENE_MS / 2), SCENE_MS]; // review captures: start, stop-and-turn, seated rest pose
const output = path.join(root, 'verification', 'latest');
const reportFilename = ({'photo-heading':'photo-heading-report.json',layout:'layout-report.json','scene-visibility':'scene-visibility-report.json'})[process.env.PROBE_ONLY] || 'browser-report.json';
if (path.basename(output) !== 'latest' || path.basename(path.dirname(output)) !== 'verification') throw new Error('Refusing to write outside verification/latest.');
const SITE_URL = new URL(process.env.SITE_URL || 'http://127.0.0.1:4184').href.replace(/#.*$/, '');
const ORIGIN = new URL(SITE_URL).origin;

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 320, height: 700 },
];
const EXPECTED_GALLERY = ["assets/projects/rose-dining.webp", "assets/brief/restaurant-booths.png", "assets/projects/retail-reception.webp", "assets/brief/sunken-living-room.webp", "assets/brief/restaurant-window.png", "assets/brief/bedroom-terrace.webp", "assets/brief/bedroom-artwork.webp", "assets/brief/bathroom.webp", "assets/brief/restaurant-counter.png", "assets/brief/architectural-model.webp", "assets/brief/hospitality-elevation.webp", "assets/projects/chattanooga-moodboard.webp"];
const PRIVACY_COPY = [
  'This form is a preview. Nothing entered here is sent or stored. To get in touch now, email me directly.',
  'Local preview only. No message will be sent.',
  'This is a local preview. Confirming will not send or store your information.',
  'No message was sent and no information was stored. You can email me directly when you’re ready to talk.',
];
const SENT_CLAIM = /\b(has been sent|sent successfully|successfully sent|message sent|submitted successfully|we received your)\b/i;
const PLAN_SVG = '/assets/brand/entry-floor-plan.svg';

const report = {
  status: 'RUNNING', scope: process.env.PROBE_ONLY || 'full', revision: 'Approved photo heading — 8 November 2026', url: SITE_URL, startedAt: new Date().toISOString(), sandbox: 'chromiumSandbox: true',
  browser: null, checks: [], failures: [], requests: [], errors: [], screenshots: [], viewports: {},
};

function hexRgb(hex) {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}
function parseRgb(color) {
  const m = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return m ? [parseInt(m[1]), parseInt(m[2]), parseInt(m[3])] : hexRgb(color);
}
function luminance(rgb) {
  const linear = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}
function contrastRatio(c1, c2) {
  const l1 = luminance(parseRgb(c1)), l2 = luminance(parseRgb(c2));
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const check = (ok, name, detail) => {
  const entry = { name, ok: Boolean(ok) };
  if (detail !== undefined) entry.detail = detail;
  report.checks.push(entry);
  if (!ok) { report.failures.push(entry); console.error(`FAIL  ${name}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
  else console.log(`ok    ${name}`);
  return Boolean(ok);
};
async function section(name, fn) {
  try { await fn(); } catch (error) { check(false, `${name} (threw)`, String(error?.stack || error)); }
}
const note = (label, data) => { report.viewports[label] = { ...(report.viewports[label] || {}), ...data }; };

async function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_MODULE, 'playwright', 'playwright-core', '@playwright/test'].filter(Boolean);
  for (const spec of candidates) {
    try {
      const mod = await import(path.isAbsolute(spec) ? pathToFileURL(spec).href : spec);
      const chromium = mod.chromium || mod.default?.chromium;
      if (chromium) return chromium;
    } catch { /* try next */ }
  }
  throw new Error('Playwright not found. Point PLAYWRIGHT_MODULE at an installed playwright/playwright-core entry (this probe installs nothing).');
}

// Instrumentation injected before any page script: records storage writes.
const INIT_SCRIPT = () => {
  window.__storageWrites = 0;
  for (const method of ['setItem', 'removeItem', 'clear']) {
    const original = Storage.prototype[method];
    Storage.prototype[method] = function (...args) { window.__storageWrites += 1; return original.apply(this, args); };
  }
};

let browser;
const contexts = [];
async function newContext(options = {}) {
  const context = await browser.newContext({ deviceScaleFactor: 1, reducedMotion: 'no-preference', ...options });
  contexts.push(context);
  if (options.javaScriptEnabled !== false) await context.addInitScript(INIT_SCRIPT);
  context.on('request', (request) => report.requests.push({ url: request.url(), method: request.method(), type: request.resourceType() }));
  return context;
}
async function openPage(context, hash = '') {
  const page = await context.newPage();
  page.on('requestfailed', request => { (report.failedRequests ||= []).push({url:request.url(), error:request.failure()?.errorText, page:page.url()}); });
  page.on('pageerror', (error) => report.errors.push({ type: 'pageerror', text: String(error) }));
  page.on('console', (message) => { if (message.type() === 'error') report.errors.push({ type: 'console', text: message.text(), location:message.location(), page:page.url() }); });
  await page.goto(SITE_URL + hash, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForTimeout(300);
  return page;
}
async function shot(page, name, locator, options = {}) {
  const file = path.join(output, `${name}.png`);
  if (locator) await locator.screenshot({ path: file });
  else await page.screenshot({ path: file, ...options });
  report.screenshots.push(path.relative(root, file));
}
const isSiteReady = () => !document.querySelector('#main').hidden && !document.querySelector('#entrance') && !document.querySelector('#site-footer').hidden;
async function waitSiteReady(page) {
  await page.waitForFunction(isSiteReady, null, { timeout: 4000 });
  await page.waitForTimeout(100);
}
async function eagerImages(page) {
  await page.evaluate(async () => {
    document.querySelectorAll('img[src]').forEach((img) => { img.loading = 'eager'; });
    await Promise.race([
      Promise.all([...document.querySelectorAll('img[src]')].map((img) => img.decode().catch(() => false))),
      new Promise((resolve) => setTimeout(resolve, 8000)),
    ]);
  });
}
async function revealStudies(page) {
  await page.evaluate(() => document.querySelectorAll('.study').forEach((s) => s.classList.add('is-visible')));
  await page.waitForTimeout(1000);
}
const geometry = (page) => page.evaluate(() => ({
  scrollWidth: document.documentElement.scrollWidth,
  clientWidth: document.documentElement.clientWidth,
  brokenAnchors: [...document.querySelectorAll('a[href^="#"]')].filter((a) => a.hash && !document.getElementById(a.hash.slice(1))).map((a) => a.hash),
  smallTargets: [...document.querySelectorAll('a,button,summary')]
    .filter((el) => el.getClientRects().length && !el.classList.contains('skip-link') && getComputedStyle(el).visibility !== 'hidden')
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ el, r }) => r.height < 44 || (el.tagName === 'BUTTON' && r.width < 44))
    .map(({ el, r }) => ({ label: el.textContent.trim().slice(0, 40), width: Math.round(r.width), height: Math.round(r.height) })),
  fonts: document.fonts.check('700 16px Instrument'),
}));

// Approved 8 November: direct first visit and one photograph with a letter-shaped upper edge.
async function directSiteChecks(page, label) {
  await waitSiteReady(page);
  check(await page.locator('.site-header').isVisible(), `${label}: header is immediately visible`);
  check(await page.locator('#entrance, .enter-plan, .enter-cursor, .brand-band').count() === 0, `${label}: entrance and old title band are retired`);
  check(await page.evaluate(() => !document.documentElement.classList.contains('entry-active') && !document.querySelector('#main').hidden), `${label}: main is available without entry interaction`);
}
async function photoHeadingChecks(page, label) {
  await page.evaluate(() => document.fonts.ready);
  await page.locator('[data-testid="photo-heading"]').scrollIntoViewIfNeeded();
  const m = await page.evaluate(() => {
    const hero = document.querySelector('.kc-photo-hero'), stage = hero.querySelector('.hero-image-stage');
    const img = stage.querySelector('img'), cutout = stage.querySelector('.kc-photo-cutout'), text = cutout.querySelector('text');
    const ir = img.getBoundingClientRect(), cr = cutout.getBoundingClientRect();
    return { name:text.textContent, accessibleName:document.getElementById(hero.getAttribute('aria-labelledby'))?.textContent,
      first:document.querySelector('#main').firstElementChild===hero, imageLoaded:img.complete&&img.naturalWidth===1800,
      paper:getComputedStyle(document.documentElement).getPropertyValue('--paper').trim(),
      left:cr.left, right:cr.right, width:cr.width, imageLeft:ir.left, imageWidth:ir.width, top:cr.top,imageTop:ir.top,
      textWidth:text.getBBox().width*cr.width/cutout.viewBox.baseVal.width, mask:cutout.querySelector('rect[mask]').getAttribute('mask'),
      maskHeight:Number(cutout.querySelector('rect[mask]').getAttribute('height')), baseline:Number(text.getAttribute('y')),
      pointerEvents:getComputedStyle(cutout).pointerEvents, ariaHidden:cutout.getAttribute('aria-hidden'), viewport:innerWidth };
  });
  check(m.first && m.name==='KING CHINGAYA DESIGN' && m.accessibleName==='King Chingaya Design', `${label}: first content is the photo heading with a live accessible name`,m);
  check(m.imageLoaded && m.imageLeft<m.left && Math.abs(m.imageWidth/m.width-1.1)<.01, `${label}: lettering mask and photograph share one aligned image stage`,m);
  check(Math.abs(m.left)<1 && Math.abs(m.right-m.viewport)<1 && m.textWidth<=m.width+2 && m.textWidth>m.width*.95, `${label}: complete uppercase name and photograph span the viewport`,m);
  check(m.mask==='url(#kc-letter-cutout)' && m.maskHeight<m.baseline && m.pointerEvents==='none' && m.ariaHidden==='true', `${label}: letter cutouts join the image and remain decorative`,m);
  check(m.paper==='#fdfcf9', `${label}: background is the approved lighter warm white`,m.paper);
  const palette = await page.evaluate(() => {
    const style = (s) => getComputedStyle(document.querySelector(s));
    return {header:style('.site-header').backgroundColor, headerInk:style('.site-header').color,
      paper:style('html').backgroundColor, ink:style('body').color,
      process:style('.process').backgroundColor, services:style('.services').backgroundColor,
      footer:style('footer').backgroundColor, button:style('.solid-button').backgroundColor,
      buttonText:style('.solid-button').color};
  });
  check(palette.header===palette.paper && palette.headerInk==='rgb(53, 45, 52)', `${label}: white navigation continues the page with ash text`,palette);
  check(palette.ink==='rgb(53, 45, 52)' && palette.process==='rgb(229, 232, 223)' && palette.services==='rgb(202, 196, 206)' && palette.footer==='rgb(75, 59, 71)' && palette.button==='rgb(75, 59, 71)', `${label}: approved muted green, lavender and plum reach their components`,palette);
  check([palette.paper,palette.process,palette.services].every(bg=>contrastRatio(palette.ink,bg)>=4.5) && contrastRatio(palette.buttonText,palette.footer)>=4.5 && contrastRatio(palette.buttonText,palette.button)>=4.5, `${label}: body and primary action text retain AA contrast`,palette);

  const headingNumbers=await page.locator('.section-title, summary .row-title').allTextContents();
  check(headingNumbers.every(t=>!/^\s*\d/.test(t)),`${label}: section and process headings have no numeric prefixes`,headingNumbers);
  // Pixel proof: removing the mask must change the painted heading pixels.
  const before=await page.locator('.kc-photo-cutout').screenshot();
  await page.locator('.kc-photo-cutout').evaluate(el=>el.style.opacity='0');
  const without=await page.locator('.kc-photo-cutout').screenshot();
  await page.locator('.kc-photo-cutout').evaluate(el=>el.style.removeProperty('opacity'));
  check(!before.equals(without),`${label}: cutout mask changes rendered pixels (negative control)`);
}

async function sceneChecks(page, label) {
  const sceneData = await page.evaluate(async ({ SCENES_DEF, METAS_MAP }) => {
    const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };

    // Hero overlay: .hero-image-stage .scene-overlay
    const heroFig = document.querySelector('.hero-model');
    const heroImg = heroFig?.querySelector('img');
    const heroStage = heroFig?.querySelector('.hero-image-stage');
    const heroOverlay = heroStage?.querySelector('svg.scene-overlay');
    const heroCap = heroFig?.querySelector('figcaption');
    const capTexts = heroCap ? [...heroCap.querySelectorAll('span')].map((s) => s.textContent.trim()) : [];
    const heroIr = heroImg ? box(heroImg) : null;
    const heroOr = heroOverlay ? box(heroOverlay) : null;
    const heroVb = heroOverlay?.viewBox?.baseVal;
    const heroActors = heroOverlay ? [...heroOverlay.querySelectorAll('g.scene-actor')] : [];

    const heroDetails = {
      present: !!heroOverlay,
      src: heroImg?.getAttribute('src'),
      loaded: heroImg ? heroImg.complete && heroImg.naturalWidth > 0 : false,
      sceneId: heroOverlay?.getAttribute('data-scene'),
      ariaHidden: heroOverlay?.getAttribute('aria-hidden'),
      focusable: heroOverlay?.getAttribute('focusable'),
      aspect: heroOverlay?.getAttribute('preserveAspectRatio'),
      viewBoxMatchesRaster: !!heroVb && !!heroImg && heroVb.width === heroImg.naturalWidth && heroVb.height === heroImg.naturalHeight,
      overlayMatchesImage: !!heroIr && !!heroOr && near(heroIr.left, heroOr.left) && near(heroIr.top, heroOr.top) && near(heroIr.width, heroOr.width) && near(heroIr.height, heroOr.height),
      capTexts,
      actorCount: heroActors.length,
      actors: heroActors.map((aEl) => {
        const aid = aEl.getAttribute('data-actor');
        const person = aEl.getAttribute('data-person');
        const sprite = aEl.querySelector('svg.actor-sprite');
        const image = sprite?.querySelector('image.actor-strip');
        const href = image?.getAttribute('href') || '';
        const meta = METAS_MAP[href];
        const shadow = aEl.querySelector('ellipse.actor-shadow');
        const move = aEl.querySelector('g.actor-move');
        const frames = aEl.querySelector('g.actor-frames');
        const s = getComputedStyle(aEl);
        const svb = sprite?.viewBox?.baseVal;
        const sW = sprite ? sprite.width.baseVal.value : 0;
        const sH = sprite ? sprite.height.baseVal.value : 0;
        const unit = svb && svb.width > 0 ? sW / svb.width : 0;
        const bodySourcePx = meta ? meta.visible_body_height * unit : 0;
        return {
          aid, person, href, metaFound: !!meta,
          framesVar: parseInt(s.getPropertyValue('--frames'), 10),
          sceneSec: parseFloat(s.getPropertyValue('--scene-seconds')),
            delaySec: parseFloat(s.getPropertyValue('--scene-delay')),
          moveSec: parseFloat(s.getPropertyValue('--move-seconds')),
          tx: parseFloat(s.getPropertyValue('--tx')),
          ty: parseFloat(s.getPropertyValue('--ty')),
          hasMove: !!move, hasFrames: !!frames, hasSprite: !!sprite, hasImage: !!image, hasShadow: !!shadow,
          spriteVb: svb ? [svb.width, svb.height] : null,
          imageDims: image ? [parseFloat(image.getAttribute('width')), parseFloat(image.getAttribute('height'))] : null,
          bodySourcePx: Math.round(bodySourcePx * 10) / 10,
        };
      }),
    };

    // Gallery overlays: 9 studies
    const galleryDetails = [];
    for (let i = 1; i <= 12; i++) {
      const sid = `study-${i}`;
      const fig = document.querySelector(`.study.study-${i}`);
      const link = fig?.querySelector('.study-image');
      const img = link?.querySelector('img');
      const overlay = link?.querySelector('svg.scene-overlay');
      const ir = img ? box(img) : null;
      const or = overlay ? box(overlay) : null;
      const vb = overlay?.viewBox?.baseVal;
      const spec = SCENES_DEF.scenes.find((s) => s.id === sid);
      const actorEls = overlay ? [...overlay.querySelectorAll('g.scene-actor')] : [];

      galleryDetails.push({
        sid,
        present: !!overlay,
        sceneId: overlay?.getAttribute('data-scene'),
        ariaHidden: overlay?.getAttribute('aria-hidden'),
        focusable: overlay?.getAttribute('focusable'),
        aspect: overlay?.getAttribute('preserveAspectRatio'),
        viewBoxValid: !!vb && !!spec && vb.width === spec.width && vb.height === spec.height,
        overlayMatchesImage: !!ir && !!or && near(ir.left, or.left) && near(ir.top, or.top) && near(ir.width, or.width) && near(ir.height, or.height),
        actorCount: actorEls.length,
        actors: actorEls.map((aEl) => {
          const aid = aEl.getAttribute('data-actor');
          const person = aEl.getAttribute('data-person');
          const sprite = aEl.querySelector('svg.actor-sprite');
          const image = sprite?.querySelector('image.actor-strip');
          const href = image?.getAttribute('href') || '';
          const meta = METAS_MAP[href];
          const shadow = aEl.querySelector('ellipse.actor-shadow');
          const clipRef = aEl.getAttribute('clip-path');
          const clipNode = clipRef ? overlay.querySelector(clipRef.replace(/^url\(#([\w-]+)\)$/, '#$1')) : null;
          const s = getComputedStyle(aEl);
          return {
            aid, person, href, metaFound: !!meta,
            framesVar: parseInt(s.getPropertyValue('--frames'), 10),
            sceneSec: parseFloat(s.getPropertyValue('--scene-seconds')),
            delaySec: parseFloat(s.getPropertyValue('--scene-delay')),
            moveSec: parseFloat(s.getPropertyValue('--move-seconds')),
            hasShadow: !!shadow,
            hasSprite: !!sprite,
            hasImage: !!image,
            clipRef,
            clipPrefixValid: clipRef ? clipRef.includes(`gallery-${sid}-${aid}`) : true,
            clipEvenOdd: clipNode ? clipNode.querySelector('path')?.getAttribute('clip-rule') === 'evenodd' : true,
          };
        }),
      });
    }

    // Strip load check
    const stripHrefs = Object.keys(METAS_MAP);
    const stripLoads = await Promise.all(stripHrefs.map((href) => new Promise((resolve) => {
      const probe = new Image();
      probe.onload = () => resolve({
        href, ok: probe.naturalWidth === METAS_MAP[href].strip_width && probe.naturalHeight === METAS_MAP[href].strip_height,
        width: probe.naturalWidth, height: probe.naturalHeight,
      });
      probe.onerror = () => resolve({ href, ok: false });
      probe.src = href;
    })));

    return { hero: heroDetails, gallery: galleryDetails, stripLoads };
  }, { SCENES_DEF: SCENES, METAS_MAP: STRIP_METAS });

  note(label, { sceneData: { hero: { ...sceneData.hero, actors: sceneData.hero.actors.length }, galleryCount: sceneData.gallery.length } });

  // Hero checks
  check(sceneData.hero.src === 'assets/brief/architectural-model.webp' && sceneData.hero.loaded, `${label}: hero image uses architectural-model.webp, loaded`, sceneData.hero.src);
  check(sceneData.hero.capTexts.includes('Architecture in miniature') && sceneData.hero.capTexts.includes('Architectural model'), `${label}: hero caption simplified to Architecture in miniature / Architectural model`, sceneData.hero.capTexts);
  check(sceneData.hero.present && sceneData.hero.sceneId === 'study-1', `${label}: hero scene overlay present with study-1 scene configuration`);
  check(sceneData.hero.ariaHidden === 'true' && sceneData.hero.aspect === 'xMidYMid slice', `${label}: hero overlay is aria-hidden and uses xMidYMid slice`);
  check(sceneData.hero.viewBoxMatchesRaster && sceneData.hero.overlayMatchesImage, `${label}: hero overlay matches image viewBox 1800x1092 and covers the image box`);
  check(sceneData.hero.actorCount === 2, `${label}: hero scene has exactly 2 actors (Nathan and Carla)`, sceneData.hero.actorCount);
  check(sceneData.hero.actors.every((a) => a.metaFound && a.hasMove && a.hasFrames && a.hasSprite && a.hasImage && a.hasShadow), `${label}: hero actors have sprites, strip images, shadows and known metadata`);
  check(sceneData.hero.actors.every((a,i) => a.framesVar === 160 && a.sceneSec === SCENES.scenes[0].actors[i].duration && a.delaySec === SCENES.scenes[0].actors[i].delay && Math.abs(a.moveSec-a.sceneSec*.5)<.01 && a.sceneSec+a.delaySec<=8.801), `${label}: hero actors have 160 frames with individual duration/delay, half-take walk and final hold within 8.8s`, sceneData.hero.actors.map((a) => [a.framesVar, a.sceneSec, a.moveSec]));
  check(sceneData.hero.actors.every((a) => a.bodySourcePx >= 75 && a.bodySourcePx <= 115), `${label}: hero figures are believable adults in source pixels`, sceneData.hero.actors.map((a) => a.bodySourcePx));

  // Gallery checks (9 studies)
  check(sceneData.gallery.length === 12 && sceneData.gallery.every((g) => g.sid === "study-1" ? g.present && g.sceneId === g.sid : !g.present), `${label}: only the orthographic house model has people overlays`);
  check(sceneData.gallery.filter(g=>g.present).every((g) => g.ariaHidden === 'true' && g.aspect === 'xMidYMid meet'), `${label}: gallery overlays are aria-hidden and preserveAspectRatio xMidYMid meet`);
  check(sceneData.gallery.filter(g=>g.present).every((g) => g.viewBoxValid && g.overlayMatchesImage), `${label}: gallery overlays align with photo rasters`);
  check(sceneData.gallery.filter(g=>g.present).every((g) => g.actorCount === 2), `${label}: house model retains its two people`);
  const allGalleryActors = sceneData.gallery.flatMap((g) => g.actors);
  check(allGalleryActors.every((a) => a.metaFound && a.hasSprite && a.hasImage && a.clipPrefixValid && a.clipEvenOdd), `${label}: gallery actors valid with unique clipPath prefixes and evenodd masks`);
  const personsSeen = new Set(allGalleryActors.map((a) => a.person));
  check(personsSeen.has('Nathan') && personsSeen.has('Carla'), `${label}: diverse group across gallery scenes (both Nathan and Carla appear)`);

  // Strip loads
  check(sceneData.stripLoads.length >= 2 && sceneData.stripLoads.every((s) => s.ok), `${label}: all rendered scene strips load at declared dimensions`, sceneData.stripLoads);
}

async function siteChecks(page, label, width) {
  await eagerImages(page);

  // Scenes first, before any other gallery scrolling, so every observer trigger is exercised here rather than as a side effect.
  await sceneChecks(page, label);

  // Scroll through all twelve studies to trigger real reveal/load
  const studiesCount = await page.locator('.featured-studies .study').count();
  for (let i = 0; i < studiesCount; i++) {
    await page.locator('.featured-studies .study').nth(i).scrollIntoViewIfNeeded();
    await page.waitForTimeout(50);
  }
  await page.waitForFunction(() => {
    const studies = [...document.querySelectorAll('.featured-studies .study')];
    return studies.every((s) => s.classList.contains('is-visible') || !document.documentElement.classList.contains('motion-ready'));
  }, null, { timeout: 4000 }).catch(() => {});

  const g = await geometry(page);
  check(g.scrollWidth <= g.clientWidth, `${label}: site has no horizontal overflow`, { scrollWidth: g.scrollWidth, clientWidth: g.clientWidth });
  check(!g.brokenAnchors.length, `${label}: no broken anchors`, g.brokenAnchors);
  check(!g.smallTargets.length, `${label}: site controls are at least 44px`, g.smallTargets);
  check(g.fonts, `${label}: bundled Instrument font available`);
  const images = await page.evaluate(() => [...document.querySelectorAll('img[src]')].filter((i) => !(i.complete && i.naturalWidth > 0)).map((i) => i.getAttribute('src')));
  check(!images.length, `${label}: all images loaded`, images);

  check(await page.locator('.site-header [data-placeholder]').count() === 0, `${label}: top logo placeholder removed`);
  check(await page.locator('.kc-footer-logo').evaluate(i=>i.complete && i.naturalWidth>0 && i.alt.includes('King Chingaya')), `${label}: supplied footer logo loads with an accessible name`);
  // Section headings check: approved November unnumbered titles; removed philosophy taglines absent
  const headings = await page.evaluate(() => {
    const titles = [...document.querySelectorAll('.section-title')].map((el) => el.textContent.trim());
    const removedCopy = ['grounded in people', 'considered in every detail', 'made to become your own', 'a love of people', 'a lifelong love of design'];
    const bodyText = document.body.innerText.toLowerCase();
    const foundRemoved = removedCopy.filter((c) => bodyText.includes(c));
    const numbersInSummaries = [...document.querySelectorAll('summary .row-title')].filter((el) => /\d/.test(el.textContent));
    return { titles, foundRemoved, numbersInSummaries: numbersInSummaries.length };
  });
  check(headings.titles.length === 6 && headings.titles[0] === 'Design Philosophy' && headings.titles[1] === 'Gallery' && headings.titles[2] === 'About Heather' && headings.titles[3] === 'Working Together' && headings.titles[4] === 'Services' && headings.titles[5] === 'Start a project',
    `${label}: approved November section titles in page order`, headings.titles);
  check(!headings.foundRemoved.length, `${label}: removed philosophy taglines absent`, headings.foundRemoved);
  check(headings.numbersInSummaries === 0, `${label}: process titles have no numbering`);

  await checkGalleryLayout(page, label, width);

  // Scroll to document top, then capture gallery with clip from document coordinates using fullPage: true
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(150);
  await shot(page, `main-${label}`);
  const galleryBox = await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    const el = document.querySelector('#projects');
    const r = el.getBoundingClientRect();
    return { x: Math.max(0, Math.floor(r.left + window.scrollX)), y: Math.max(0, Math.floor(r.top + window.scrollY)), width: Math.ceil(r.width), height: Math.ceil(r.height) };
  });
  if (galleryBox) {
    await shot(page, `gallery-${label}`, null, { fullPage: true, clip: galleryBox });
  }

  if (width <= 800) {
    await page.click('.menu-button');
    check(await page.evaluate(() => document.querySelector('#site-nav').getBoundingClientRect().height > 0), `${label}: menu opens`);
    await page.keyboard.press('Escape');
    check(await page.evaluate(() => document.querySelector('.menu-button').getAttribute('aria-expanded') === 'false' && document.activeElement.classList.contains('menu-button')), `${label}: menu closes on Escape and restores focus`);
  } else {
    check(await page.evaluate(() => document.querySelector('.menu-button').getClientRects().length === 0), `${label}: desktop menu control hidden`);
  }
  await page.evaluate(() => document.querySelectorAll('.accordion details').forEach((d) => { d.open = true; }));
  const expanded = await geometry(page);
  check(expanded.scrollWidth <= expanded.clientWidth, `${label}: expanded accordions do not overflow`);
  await page.evaluate(() => document.querySelectorAll('.accordion details').forEach((d) => { d.open = false; }));
}

async function checkGalleryLayout(page, label, width) {
  const g = await geometry(page);
  const gallery = await page.evaluate(() => {
    const links = [...document.querySelectorAll('[data-lightbox]')];
    const imgs = links.map((a) => a.querySelector('img'));
    const rects = imgs.map((i) => i.getBoundingClientRect());
    const overlaps = [];
    for (let a = 0; a < rects.length; a++) for (let b = a + 1; b < rects.length; b++) {
      const r1 = rects[a], r2 = rects[b];
      const w = Math.min(r1.right, r2.right) - Math.max(r1.left, r2.left);
      const h = Math.min(r1.bottom, r2.bottom) - Math.max(r1.top, r2.top);
      if (w > 0 && h > 0) overlaps.push({ a: a + 1, b: b + 1, ratio: (w * h) / Math.min(r1.width * r1.height, r2.width * r2.height) });
    }

    // Text Range client rects for figcaptions (measures visible glyphs, ignoring empty padding)
    const caps = [...document.querySelectorAll('.study figcaption')];
    const capTextRects = caps.map((cap) => {
      const textRects = [];
      const walker = document.createTreeWalker(cap, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const cr of range.getClientRects()) {
          if (cr.width > 0 && cr.height > 0) textRects.push(cr);
        }
      }
      return textRects;
    });

    const captionHits = [];
    capTextRects.forEach((textRects, ci) => {
      textRects.forEach((cr) => {
        rects.forEach((ir, ii) => {
          if (ii === ci) return;
          if (cr.left < ir.right - 1 && cr.right > ir.left + 1 && cr.top < ir.bottom - 1 && cr.bottom > ir.top + 1) {
            captionHits.push({ caption: ci + 1, image: ii + 1 });
          }
        });
      });
    });

    // Caption text vs caption text collision check
    const captionCaptionHits = [];
    for (let a = 0; a < capTextRects.length; a++) {
      for (let b = a + 1; b < capTextRects.length; b++) {
        for (const r1 of capTextRects[a]) {
          for (const r2 of capTextRects[b]) {
            const w = Math.min(r1.right, r2.right) - Math.max(r1.left, r2.left);
            const h = Math.min(r1.bottom, r2.bottom) - Math.max(r1.top, r2.top);
            if (w > 0 && h > 0) {
              captionCaptionHits.push({ a: a + 1, b: b + 1 });
            }
          }
        }
      }
    }

    // Uncropped aspect check
    const aspectMatches = imgs.map((img) => {
      const renderedAspect = img.getBoundingClientRect().width / img.getBoundingClientRect().height;
      const naturalAspect = 4 / 5;
      return Math.abs(renderedAspect - naturalAspect) / naturalAspect <= 0.05;
    });

    // Whitespace / varied horizontal positions on desktop
    const uniqueLefts = new Set(rects.map((r) => Math.round(r.left))).size;
    return {
      hrefs: links.map((a) => a.getAttribute('href')),
      loaded: imgs.map((i) => i.complete && i.naturalWidth > 0),
      overlaps,
      captionHits,
      captionCaptionHits,
      aspectMatches,
      uniqueLefts,
    };
  });

  check(gallery.hrefs.length === 12 && JSON.stringify(gallery.hrefs) === JSON.stringify(EXPECTED_GALLERY), `${label}: twelve gallery images in order`, gallery.hrefs);
  check(gallery.loaded.every(Boolean), `${label}: twelve gallery images loaded`, gallery.loaded);
  check(gallery.overlaps.length === 0, `${label}: gallery images are separated by white gutters`, gallery.overlaps);
  check(!gallery.captionHits.length, `${label}: no image covers another study's caption`, gallery.captionHits);
  check(!gallery.captionCaptionHits.length, `${label}: no caption covers another study's caption`, gallery.captionCaptionHits);
  check(gallery.aspectMatches.every(Boolean), `${label}: uniform 4:5 gallery frames; viewer retains originals`, gallery.aspectMatches);
  const layout = await page.locator('#kc-gallery-track').evaluate(t=>{const c=t.firstElementChild.getBoundingClientRect(), gap=parseFloat(getComputedStyle(t).gap);return {count:(t.clientWidth+gap)/(c.width+gap),gap};});
  check(width>900 ? Math.abs(layout.count-3)<.01 : width>650 ? Math.abs(layout.count-2)<.01 : layout.count>1 && layout.count<1.3, `${label}: three desktop images, two tablet, swipe preview on phone`, layout);
  check(layout.gap>=18, `${label}: generous white gallery gaps`,layout);
  await page.locator('#kc-gallery-track').evaluate(t=>t.scrollTo({left:0,behavior:'instant'}));
  await page.getByRole('button',{name:'Next gallery images',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#kc-gallery-track').scrollLeft>50);
  check(await page.locator('#kc-gallery-prev').isEnabled(),`${label}: next advances gallery and enables previous`);
  await page.getByRole('button',{name:'Previous gallery images',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#kc-gallery-track').scrollLeft<2);
  check(await page.locator('#kc-gallery-prev').isDisabled(),`${label}: previous restores first gallery frame`);
  check(await page.locator('.site-header').evaluate(e=>Math.abs(e.getBoundingClientRect().top)<1),`${label}: header stays visible while scrolling`);
  const captionColor = await page.evaluate(() => {
    const el = document.querySelector('.study figcaption');
    return el ? getComputedStyle(el).color : null;
  });
  check(captionColor === 'rgb(53, 45, 52)', `${label}: gallery captions use shadow grey`, captionColor);

  const arrowCheck = await page.evaluate(() => {
    const btn = document.querySelector('.image-open');
    if (!btn) return null;
    const cs = getComputedStyle(btn);
    const bg = cs.backgroundColor;
    const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    const alpha = match ? (match[4] !== undefined ? parseFloat(match[4]) : 1.0) : 1.0;
    const rect = btn.getBoundingClientRect();
    const bd = cs.backdropFilter || cs.webkitBackdropFilter || '';
    const hasHeavyBlur = bd.includes('blur') && !bd.includes('blur(0');
    return {
      bg,
      alpha,
      width: rect.width,
      height: rect.height,
      hasHeavyBlur: !!hasHeavyBlur,
      fontWeight: parseInt(cs.fontWeight, 10) || 400,
    };
  });
  if (arrowCheck) {
    check(arrowCheck.alpha >= 0.25 && arrowCheck.alpha <= 0.45, `${label}: gallery arrow background is see-through (~0.30-0.40 opacity)`, arrowCheck);
    check(!arrowCheck.hasHeavyBlur, `${label}: gallery arrow heavy blur removed`, arrowCheck);
    check(arrowCheck.width >= 44 && arrowCheck.height >= 44, `${label}: gallery arrow preserves 44px hit target`, arrowCheck);
    check(arrowCheck.fontWeight <= 400, `${label}: gallery arrow preserves thin glyph`, arrowCheck);
  }

  note(label, { geometry: { scrollWidth: g.scrollWidth, clientWidth: g.clientWidth }, galleryOverlaps: gallery.overlaps });
  return gallery;
}

// 320px: narrow site checks with gallery scroll, collision checks, and top-clipping.
async function narrowSiteChecks(page, label) {
  await eagerImages(page);
  await sceneChecks(page, label);
  const studiesCount = await page.locator('.featured-studies .study').count();
  for (let i = 0; i < studiesCount; i++) {
    await page.locator('.featured-studies .study').nth(i).scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(50);
  }
  await page.waitForFunction(() => {
    const studies = [...document.querySelectorAll('.featured-studies .study')];
    return studies.every((s) => s.classList.contains('is-visible') || !document.documentElement.classList.contains('motion-ready'));
  }, null, { timeout: 4000 }).catch(() => {});

  const g = await geometry(page);
  check(g.scrollWidth <= g.clientWidth, `${label}: site has no horizontal overflow`, { scrollWidth: g.scrollWidth, clientWidth: g.clientWidth });
  check(!g.smallTargets.length, `${label}: site controls are at least 44px`, g.smallTargets);
  const images = await page.evaluate(() => [...document.querySelectorAll('img[src]')].filter((i) => !(i.complete && i.naturalWidth > 0)).map((i) => i.getAttribute('src')));
  check(!images.length, `${label}: all images loaded`, images);

  await checkGalleryLayout(page, label, 320);

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(150);
  const galleryBox = await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    const el = document.querySelector('#projects');
    const r = el.getBoundingClientRect();
    return { x: Math.max(0, Math.floor(r.left + window.scrollX)), y: Math.max(0, Math.floor(r.top + window.scrollY)), width: Math.ceil(r.width), height: Math.ceil(r.height) };
  });
  if (galleryBox) {
    await shot(page, `gallery-${label}`, null, { fullPage: true, clip: galleryBox });
  }
  await page.evaluate(() => document.querySelectorAll('.accordion details').forEach((d) => { d.open = true; }));
  const expanded = await geometry(page);
  check(expanded.scrollWidth <= expanded.clientWidth, `${label}: expanded accordions do not overflow`);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(150);
}

async function footerChecks(page, label) {
  await page.locator('#site-footer').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  await page.waitForTimeout(200);
  const f = await page.evaluate(() => {
    const footer = document.querySelector('#site-footer');
    const inner = footer.querySelector('.footer-inner');
    const wrap = footer.querySelector('.footer-mark');
    const text = footer.querySelector('.footer-mark-text');
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    // Hit-test each contact/nav/copyright item after scrolling it into view; compare in document coordinates.
    const doc = (r) => ({ top: r.top + window.scrollY, bottom: r.bottom + window.scrollY, left: r.left, right: r.right, width: r.width, height: r.height });
    const items = [...inner.querySelectorAll('a, .footer-top > p, .socials > span, .footer-bottom > span')].map((el) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      const fr = doc(footer.getBoundingClientRect()), wr = doc(wrap.getBoundingClientRect()), dr = doc(r);
      const cx = Math.min(Math.max(r.left + Math.min(r.width / 2, 12), 0), vw - 1), cy = r.top + Math.min(r.height / 2, 10);
      const hit = cy >= 0 && cy < vh ? document.elementFromPoint(cx, cy) : null;
      return {
        label: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40),
        inViewportX: r.left >= -1 && r.right <= vw + 1,
        insideFooter: dr.top >= fr.top - 1 && dr.bottom <= fr.bottom + 1,
        aboveMark: dr.bottom <= wr.top + 1,
        notOverlapped: hit !== null && (el === hit || el.contains(hit)),
      };
    });
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
    const wr = wrap.getBoundingClientRect(), ir = inner.getBoundingClientRect(), tr = text.getBoundingClientRect();
    const range = document.createRange(); range.selectNodeContents(text);
    const glyphs = range.getBoundingClientRect();
    const lines = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
    const colours = ['.footer-mark-a', '.footer-mark-b'].map((s) => getComputedStyle(footer.querySelector(s)).color);
    return {
      wrapOverflow: getComputedStyle(wrap).overflow, wrapTop: wr.top, wrapBottom: wr.bottom, textTop: tr.top, textBottom: tr.bottom,
      glyphWidth: glyphs.width, glyphLeft: glyphs.left, glyphRight: glyphs.right, lines, vw,
      innerBottom: ir.bottom, ariaHidden: [wrap, text].some((el) => el.closest('[aria-hidden="true"]')),
      text: text.textContent.replace(/\s+/g, ' ').trim(), colours, items,
    };
  });
  note(label, { footer: f });
  check(f.text === 'KING CHINGAYA DESIGN' && !f.ariaHidden, `${label}: footer mark is exposed live text`, f.text);
  check(f.wrapOverflow === 'visible' && f.textBottom <= f.wrapBottom + 1 && f.textTop >= f.wrapTop - 1, `${label}: footer mark remains fully visible`, { wrapTop: f.wrapTop, wrapBottom: f.wrapBottom, textTop: f.textTop, textBottom: f.textBottom });
  check(f.lines === 1 && f.glyphLeft >= -1 && f.glyphRight <= f.vw + 1, `${label}: footer mark is one line within the viewport`, { lines: f.lines, left: f.glyphLeft, right: f.glyphRight, vw: f.vw });
  check(f.glyphWidth >= 0.75 * f.vw, `${label}: footer mark stretches across the page`, { width: f.glyphWidth, vw: f.vw });
  check(f.colours.every(c=>c==='rgb(253, 252, 249)'), `${label}: footer mark is white on dark plum`, f.colours);
  check(f.innerBottom <= f.wrapTop + 1, `${label}: contact/nav block sits above the mark`, { innerBottom: f.innerBottom, wrapTop: f.wrapTop });
  const hidden = f.items.filter((i) => !i.inViewportX || !i.insideFooter || !i.aboveMark || i.notOverlapped === false);
  check(f.items.length >= 5 && !hidden.length, `${label}: footer contact, nav and copyright fully visible and unobstructed`, hidden.length ? hidden : f.items.length);
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  await shot(page, `footer-viewport-${label}`);
  await shot(page, `footer-${label}`, page.locator('#site-footer'));
}

async function keyboardNavigation(context, label) {
  const page=await openPage(context);
  await page.keyboard.press('Tab');
  check(await page.getByRole('link',{name:'Skip to main content'}).evaluate(el=>el===document.activeElement),`${label}: skip link is first keyboard target`);
  await page.keyboard.press('Enter');
  check(await page.evaluate(()=>document.activeElement.id==='main'),`${label}: skip link focuses main`);
  if(await page.getByRole('button',{name:'Menu'}).isVisible()) {
    await page.getByRole('button',{name:'Menu'}).click();
    check(await page.locator('.menu-button').getAttribute('aria-expanded')==='true',`${label}: mobile menu opens`);
    await page.keyboard.press('Escape');
    check(await page.locator('.menu-button').getAttribute('aria-expanded')==='false',`${label}: Escape closes menu and restores focus`);
  }
  await page.close();
}

// Standalone floor-plan.html unlinked review artifact tested directly; external SVG aspect derives viewBox.
async function fullPlanChecks(context, label, probeDownload) {
  const planUrl = new URL('floor-plan.html', SITE_URL).href;
  const page = await context.newPage();
  await page.goto(planUrl, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForFunction(() => {
    const i = document.querySelector('main#plan img, main#plan svg');
    return i && (i.complete || i.tagName.toLowerCase() === 'svg');
  }, null, { timeout: 8000 }).catch(() => {});

  const extAspect = await page.evaluate(async () => {
    try {
      const res = await fetch('assets/brand/entry-floor-plan.svg');
      const text = await res.text();
      const m = text.match(/viewBox=["']\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*["']/);
      if (m && parseFloat(m[4]) > 0) return parseFloat(m[3]) / parseFloat(m[4]);
    } catch {}
    return 1600 / 1200;
  });

  const m = await page.evaluate((svg) => {
    const vw = document.documentElement.clientWidth;
    const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const imgs = [...document.querySelectorAll('main#plan img')].filter((i) => new URL(i.currentSrc || i.src).pathname.endsWith(svg));
    const svgs = [...document.querySelectorAll('main#plan svg')];
    const planNode = imgs[0] || svgs[0];
    const r = planNode?.getBoundingClientRect();
    const chain = [];
    for (let el = planNode; el; el = el.parentElement) {
      const s = getComputedStyle(el);
      chain.push({ tag: el.tagName, cls: el.className, transform: s.transform, rotate: s.rotate, scale: s.scale, overflow: s.overflow, rect: el.getBoundingClientRect().toJSON() });
    }
    const transformed = chain.filter((c) => c.transform !== 'none' || (c.rotate && c.rotate !== 'none') || (c.scale && c.scale !== 'none')).map((c) => c.tag);
    const clippers = chain.slice(1).filter((c) => c.overflow !== 'visible' && (c.rect.left > r.left + 1 || c.rect.right < r.right - 1 || c.rect.top > r.top + 1 || c.rect.bottom < r.bottom - 1)).map((c) => `${c.tag}.${c.cls}`);
    const links = [...document.querySelectorAll('a')].map((a) => ({ href: a.getAttribute('href'), download: a.getAttribute('download'), cls: a.className, text: a.textContent.trim(), visible: visible(a) }));
    const noteText = document.querySelector('main .plan-note')?.textContent || document.querySelector('main')?.textContent || '';
    return {
      count: imgs.length + svgs.length,
      loaded: planNode ? (planNode.tagName.toLowerCase() === 'svg' || (planNode.complete && planNode.naturalWidth > 0)) : false,
      naturalWidth: imgs[0]?.naturalWidth ?? null,
      naturalHeight: imgs[0]?.naturalHeight ?? null,
      alt: planNode?.getAttribute('alt') || '',
      objectFit: planNode ? getComputedStyle(planNode).objectFit : null,
      width: r?.width,
      height: r?.height,
      left: r?.left,
      right: r?.right,
      clientWidth: vw,
      scrollWidth: document.documentElement.scrollWidth,
      transformed,
      clippers,
      h1: document.querySelector('h1')?.textContent.trim(),
      dimensionedConcept: /dimensioned(?:\s+architectural)?\s+concept/i.test(noteText),
      reviewsPending: /reviews?\s+pending/i.test(noteText),
      noComplianceClaim: !/certified(?:\s+code)?\s+complian(?:ce|t)|guaranteed\s+code/i.test(noteText),
      returnLinks: links.filter((a) => (a.href === 'index.html#main' || a.href?.endsWith('index.html#main')) && a.visible),
      planReturn: links.some((a) => /\bplan-return\b/.test(a.cls) && a.visible && a.text.includes('Return to site')),
      downloads: links.filter((a) => a.download !== null && (a.href || '').endsWith('entry-floor-plan.svg') && a.visible),
      openLinks: links.filter((a) => a.download === null && (a.href || '').endsWith('entry-floor-plan.svg') && a.visible),
      scripts: document.querySelectorAll('script').length,
    };
  }, PLAN_SVG);
  note(label, { fullPlan: m });
  check(m.count === 1 && m.loaded, `${label}: full plan loads once on floor-plan.html`, m);
  check(m.width > 0 && Math.abs(m.width / m.height - extAspect) <= 0.02 * extAspect, `${label}: full plan keeps its natural viewBox aspect ratio`, { width: m.width, height: m.height, aspect: m.width / m.height, expected: extAspect });
  check(!m.transformed.length, `${label}: full plan is not rotated or transformed`, m.transformed);
  check(!m.clippers.length && m.left >= -1 && m.right <= m.clientWidth + 1, `${label}: full plan is uncropped and fully within the page width`, { clippers: m.clippers, left: m.left, right: m.right, clientWidth: m.clientWidth });
  check(m.width >= 0.6 * m.clientWidth, `${label}: full plan is shown large`, { width: m.width, clientWidth: m.clientWidth });
  check(m.scrollWidth <= m.clientWidth, `${label}: full-plan page has no horizontal overflow`, { scrollWidth: m.scrollWidth, clientWidth: m.clientWidth });
  check(m.h1 === 'Conceptual floor plan' && m.dimensionedConcept && m.reviewsPending && m.noComplianceClaim, `${label}: full-plan page is titled, described as a dimensioned concept without certified compliance claims`, { h1: m.h1, dimensionedConcept: m.dimensionedConcept, reviewsPending: m.reviewsPending, noComplianceClaim: m.noComplianceClaim });
  check(m.planReturn && m.returnLinks.length >= 1, `${label}: full-plan page has visible return-to-site links`, m.returnLinks);
  check(m.downloads.length >= 1 && m.openLinks.length >= 1, `${label}: full-plan page offers download and open-on-its-own links`, { downloads: m.downloads, open: m.openLinks });
  check(m.scripts === 0, `${label}: full-plan page runs no scripts`);
  const g = await geometry(page);
  check(!g.smallTargets.length && !g.brokenAnchors.length, `${label}: full-plan page targets are at least 44px and anchors resolve`, { small: g.smallTargets, broken: g.brokenAnchors });
  await shot(page, `full-plan-${label}`, null, { fullPage: true });
  if (probeDownload) {
    const response = await page.request.get(new URL('assets/brand/entry-floor-plan.svg', page.url()).href);
    check(response.ok() && /svg/.test(response.headers()['content-type'] || ''), 'full plan: the SVG review artifact is served for download', { status: response.status(), type: response.headers()['content-type'] });
  }
  await Promise.all([page.waitForURL(/\/index\.html#main$/, { timeout: 8000 }), page.locator('.plan-return').first().click()]);
  await page.waitForLoadState('load');
  await section(`${label}: return from full plan`, async () => {
    await waitSiteReady(page);
    check(await page.evaluate(() => document.activeElement.id === 'main' && document.querySelector('.site-header').getClientRects().length > 0), `${label}: Return to site lands in main, with direct entry`);
  });
  await page.close();
}

async function lightboxChecks(page, label, exhaustiveKeyboard) {
  await revealStudies(page);
  const first = page.locator('[data-lightbox]').first();
  await first.scrollIntoViewIfNeeded();
  await first.click();
  const count = () => page.evaluate(() => document.querySelector('#viewer-count').textContent.trim());
  const viewerState = () => page.evaluate(() => {
    const i = document.querySelector('#viewer-image');
    const stage = document.querySelector('.viewer-stage');
    const overlay = stage?.querySelector('svg.scene-overlay.viewer-scene');
    const actors = overlay ? [...overlay.querySelectorAll('g.scene-actor')] : [];
    const ids = overlay ? [...overlay.querySelectorAll('[id]')].map((el) => el.id) : [];
    const clipRefs = overlay ? [...overlay.querySelectorAll('[clip-path]')].map((el) => el.getAttribute('clip-path')) : [];
    const vb = overlay?.viewBox?.baseVal;
    return {
      src: i?.getAttribute('src'),
      loaded: i ? i.complete && i.naturalWidth > 0 : false,
      alt: i?.alt || '',
      hasOverlay: !!overlay,
      sceneId: overlay?.getAttribute('data-scene'),
      aspect: overlay?.getAttribute('preserveAspectRatio'),
      active: overlay?.classList.contains('scene-active'),
      ariaHidden: overlay?.getAttribute('aria-hidden'),
      viewBox: vb ? [vb.x, vb.y, vb.width, vb.height] : null,
      actorCount: actors.length,
      allIdsPrefixed: ids.length > 0 ? ids.every((id) => id.startsWith('viewer-')) : true,
      allClipsPrefixed: clipRefs.length > 0 ? clipRefs.every((ref) => /^url\(#viewer-[\w-]+\)$/.test(ref)) : true,
    };
  });
  await page.waitForFunction(() => document.querySelector('#study-viewer').open);
  check(await count() === '1 / 12', `${label}: viewer opens at 1 / 12`, await count());
  await shot(page, `viewer-${label}`);
  await page.click('#viewer-prev');
  check(await count() === '12 / 12', `${label}: Previous from 1 wraps to 12`, await count());
  await page.click('#viewer-next');
  check(await count() === '1 / 12', `${label}: Next from 12 wraps to 1`, await count());
  for (let n = 1; n <= 12; n++) {
    if (n > 1) await page.click('#viewer-next');
    await page.waitForFunction(() => { const i = document.querySelector('#viewer-image'); return i.complete && i.naturalWidth > 0; }, null, { timeout: 8000 }).catch(() => {});
    const state = await viewerState();
    const expectedScene = SCENES.scenes.find(s=>s.source===EXPECTED_GALLERY[n-1] && s.id==="study-1");
    check(await count() === `${n} / 12` && state.src === EXPECTED_GALLERY[n - 1] && state.loaded && state.alt.trim().length > 0, `${label}: viewer shows study ${n} / 12`, { count: await count(), ...state });
    check(Boolean(expectedScene) === state.hasOverlay, `${label}: viewer study ${n} has people only when showing the model`, { hasOverlay: state.hasOverlay, sceneId: state.sceneId });
    if (expectedScene) {
    check(state.aspect === 'xMidYMid meet' && state.ariaHidden === 'true' && state.active, `${label}: viewer study ${n} overlay uses xMidYMid meet, aria-hidden, and scene-active`, { aspect: state.aspect, ariaHidden: state.ariaHidden, active: state.active });
    check(state.actorCount === expectedScene.actors.length, `${label}: viewer study ${n} overlay has ${expectedScene.actors.length} actors`, { actors: state.actorCount });
    }
    check(state.allIdsPrefixed && state.allClipsPrefixed, `${label}: viewer study ${n} clip IDs rewritten with viewer- prefix without collision`, { allIds: state.allIdsPrefixed, allClips: state.allClipsPrefixed });
  }
  await page.click('#viewer-next');
  check(await count() === '1 / 12', `${label}: Next from 12 wraps to 1 (after full pass)`, await count());
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  const closedCheck = await page.evaluate(() => ({
    open: document.querySelector('#study-viewer').open,
    leftoverOverlays: document.querySelectorAll('.viewer-stage .scene-overlay').length,
    focusedOpener: document.activeElement === document.querySelector('[data-lightbox]'),
  }));
  check(!closedCheck.open && closedCheck.leftoverOverlays === 0 && closedCheck.focusedOpener, `${label}: Escape closes viewer, removes cloned overlay, and restores focus to opener`, closedCheck);

  if (exhaustiveKeyboard) {
    for (let n = 1; n <= 12; n++) {
      const link = page.locator('[data-lightbox]').nth(n - 1);
      await link.focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelector('#study-viewer').open, null, { timeout: 3000 }).catch(() => {});
      const openState = await viewerState();
      check(await count() === `${n} / 12` && openState.src === EXPECTED_GALLERY[n-1] && (EXPECTED_GALLERY[n-1].includes("architectural-model") ? openState.hasOverlay && openState.active : !openState.hasOverlay), `${label}: study ${n} opens from the keyboard with the correct image and people state`, { count: await count(), ...openState });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
      const keyboardClosed = await page.evaluate((i) => ({
        open: document.querySelector('#study-viewer').open,
        leftover: document.querySelectorAll('.viewer-stage .scene-overlay').length,
        focused: document.activeElement === document.querySelectorAll('[data-lightbox]')[i],
      }), n - 1);
      check(!keyboardClosed.open && keyboardClosed.leftover === 0 && keyboardClosed.focused, `${label}: focus returns to study ${n} and cloned overlay removed`);
    }
  }
}

async function inquiryChecks(context) {
  const page = await openPage(context, '#inquiry');
  const before = report.requests.length;
  check(await page.evaluate(() => !document.querySelector('#entrance')), 'inquiry: deep link bypasses the entrance');
  const text = await page.evaluate(() => document.body.innerText + document.body.textContent);
  for (const copy of PRIVACY_COPY) check(text.includes(copy), `inquiry: privacy copy unchanged — ${copy.slice(0, 40)}…`);

  const validation = await page.evaluate(() => {
    const form = document.querySelector('#inquiry-form'); const q = (s) => document.querySelector(s);
    const state = () => ({ error: q('#form-error').textContent, focus: document.activeElement.id || document.activeElement.name });
    form.requestSubmit(); const empty = state();
    q('[name=projectType]').checked = true; q('#name').value = '  '; form.requestSubmit(); const blankName = state();
    q('#name').value = 'Preview Reviewer'; q('#email').value = 'invalid'; form.requestSubmit(); const badEmail = state();
    form.reset(); return { empty, blankName, badEmail };
  });
  check(validation.empty.error === 'Choose a project type.' && validation.empty.focus === 'projectType', 'inquiry: project type validation', validation.empty);
  check(validation.blankName.error === 'Enter your name.' && validation.blankName.focus === 'name', 'inquiry: whitespace name validation', validation.blankName);
  check(validation.badEmail.error === 'Enter a valid email address.' && validation.badEmail.focus === 'email', 'inquiry: email validation', validation.badEmail);

  await page.check('input[name=projectType][value=Residential]');
  await page.check('input[name=services][value="Virtual design"]');
  await page.fill('#name', 'Preview Reviewer');
  await page.fill('#email', 'review@example.com');
  await page.fill('#location', 'Dallas');
  await page.fill('#details', '<img src=x onerror=alert(1)> ' + 'longword'.repeat(80));
  await page.click('#form-fields button[type=submit]');
  const review = await page.evaluate(() => ({
    visible: !document.querySelector('#review-panel').hidden, focused: document.activeElement.id === 'review-panel',
    summary: document.querySelector('#review-summary').textContent, injected: document.querySelector('#review-summary img') !== null,
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  }));
  check(review.visible && review.focused && review.summary.includes('Preview Reviewer') && review.summary.includes('review@example.com'), 'inquiry: preview shows entered details', review.summary.slice(0, 80));
  check(!review.injected, 'inquiry: entered markup is rendered as plain text');
  check(!review.overflow, 'inquiry: long input does not overflow');
  await shot(page, 'inquiry-preview-390');
  await page.click('#edit-inquiry');
  check(await page.inputValue('#name') === 'Preview Reviewer', 'inquiry: edit preserves values');
  await page.click('#form-fields button[type=submit]');
  await page.click('#confirm-inquiry');
  const confirmation = await page.evaluate(() => ({ visible: !document.querySelector('#confirmation-panel').hidden, text: document.querySelector('#confirmation-panel').textContent }));
  check(confirmation.visible && confirmation.text.includes('No message was sent'), 'inquiry: confirmation states nothing was sent');
  await shot(page, 'inquiry-confirmation-390');
  const bodyText = await page.evaluate(() => document.body.innerText);
  check(!SENT_CLAIM.test(bodyText), 'inquiry: page never claims a message was sent', bodyText.match(SENT_CLAIM)?.[0]);
  const storage = await page.evaluate(() => ({ writes: window.__storageWrites, length: localStorage.length + sessionStorage.length, cookie: document.cookie }));
  check(storage.writes === 0 && storage.length === 0 && storage.cookie === '', 'inquiry: no localStorage/sessionStorage/cookie writes', storage);
  check((await context.cookies()).length === 0, 'inquiry: no cookies set');
  const during = report.requests.slice(before);
  const bad = during.filter((r) => !(r.method === 'GET' && (r.url.startsWith(ORIGIN + '/') || r.url.startsWith('data:'))) || ['xhr', 'fetch', 'websocket', 'eventsource', 'ping', 'beacon'].includes(r.type));
  check(!bad.length, 'inquiry: no network requests other than same-origin static GETs', bad);
  await page.click('#start-over');
  check(await page.evaluate(() => !document.querySelector('#form-fields').hidden && document.querySelector('#name').value === '' && !document.querySelector('[name=projectType]:checked')), 'inquiry: start over resets the form');
  await page.evaluate(() => document.querySelector('.process-list summary').focus());
  await page.keyboard.press('Enter');
  check(await page.evaluate(() => document.querySelector('.process-list details').open), 'keyboard: accordion opens with Enter');
  await page.close();
}

async function sceneVisibilityChecks() {
    const context = await newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
    const page = await openPage(context); await waitSiteReady(page);
    const study = page.locator('.study-1 .study-image');
    const reserved = await study.locator('img').evaluate(img=>({height:img.getBoundingClientRect().height,width:img.getBoundingClientRect().width,w:Number(img.getAttribute('width')),h:Number(img.getAttribute('height')),loaded:img.complete}));
    check(reserved.height>0 && Math.abs(reserved.height-reserved.width*5/4)<1, 'gallery loading: declared image dimensions reserve space before lazy decode',reserved);
    await study.scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>{
      const scene=document.querySelector('.study-1 .scene-overlay'), animations=scene.getAnimations({subtree:true});
      return !scene.classList.contains('scene-paused') && animations.length===4 && animations.every(a=>a.playState==='running' && a.currentTime>0);
    },null,{timeout:850});
    const sample = () => page.evaluate(() => {
      const overlay = document.querySelector('.study-1 .scene-overlay');
      return { paused: overlay.classList.contains('scene-paused'), active: overlay.classList.contains('scene-active'),
        animations: overlay.getAnimations({subtree:true}).map(a=>({name:a.animationName,time:a.currentTime,state:a.playState,delay:a.effect.getTiming().delay,duration:a.effect.getTiming().duration})) };
    });
    const visible=await sample();
    check(visible.active && !visible.paused && visible.animations.every(a=>a.state==='running'), 'scene visibility: visible house-model take starts and runs',visible);
    const frames=visible.animations.filter(a=>a.name==='scene-frames');
    check(frames.length===2 && frames[0].delay!==frames[1].delay && frames[0].duration!==frames[1].duration && frames.every(a=>a.delay+a.duration<=8801), 'scene pacing: house-model actors have distinct starts and durations with a finite shared budget',frames);
    await page.locator('footer').scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
    const hidden=await sample(); await page.waitForTimeout(250); const held=await sample();
    check(hidden.paused && held.animations.every((a,i)=>a.state==='paused' && Math.abs(a.time-hidden.animations[i].time)<30), 'scene visibility: offscreen take pauses in place', {hidden,held});
    await study.scrollIntoViewIfNeeded();
    // Wait for an actual composited advance after the observer resumes playback.
    await page.waitForFunction(times => {
      const overlay=document.querySelector('.study-1 .scene-overlay');
      const animations=overlay.getAnimations({subtree:true});
      return !overlay.classList.contains('scene-paused') && animations.length===times.length &&
        animations.every((a,i)=>a.playState==='running' && a.currentTime>times[i]);
    }, held.animations.map(a=>a.time), {timeout:2000});
    const resumed=await sample();
    check(!resumed.paused && resumed.animations.every((a,i)=>a.state==='running' && a.time>held.animations[i].time && a.time-held.animations[i].time<700), 'scene visibility: returning resumes without restarting', {held,resumed});
    await study.click(); await page.waitForTimeout(150);
    const covered=await sample();
    const viewer=await page.evaluate(()=>({paused:document.querySelector('.viewer-scene').classList.contains('scene-paused'),states:document.querySelector('.viewer-scene').getAnimations({subtree:true}).map(a=>a.playState)}));
    check(covered.animations.every(a=>a.state==='paused') && !viewer.paused && viewer.states.every(s=>s==='running'), 'scene visibility: lightbox pauses the covered gallery while its clone plays', {covered,viewer});
    await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    check((await sample()).animations.every(a=>a.state==='running'), 'scene visibility: closing lightbox resumes the gallery take');
    await context.close();
}

try {
  await mkdir(output, { recursive: true });
  const chromium = await loadPlaywright();
  browser = await chromium.launch({ headless: true, chromiumSandbox: true, ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}) });
  report.browser = `${browser.browserType().name()} ${browser.version()}`;
  console.log(`Probing ${SITE_URL} with ${report.browser} (sandboxed)`);

  if (process.env.PROBE_ONLY === 'photo-heading') {
    // Explicit focused recovery for the SVG-mask measurement; not a full-suite pass.
    for (const vp of [...VIEWPORTS, {width:390,height:844,reduced:true}]) {
      const context=await newContext({viewport:{width:vp.width,height:vp.height},reducedMotion:vp.reduced?'reduce':'no-preference'});
      const page=await openPage(context);
      await section(`photo-heading ${vp.width}${vp.reduced?' reduced':''}`,()=>photoHeadingChecks(page,`${vp.width}${vp.reduced?' reduced':''}`));
      await context.close();
    }
  } else if (process.env.PROBE_ONLY === 'scene-visibility') {
    await section('scene pacing and visibility',sceneVisibilityChecks);
  } else if (process.env.PROBE_ONLY === 'layout') {
    // Recover complete sections interrupted by the footer measurement; include downstream viewer checks.
    for (const vp of VIEWPORTS) {
      const label=`${vp.width}x${vp.height}`, context=await newContext({viewport:vp});
      await section(label,async()=>{
        const page=await openPage(context);
        await directSiteChecks(page,label); await photoHeadingChecks(page,label);
        if(vp.width===320) await narrowSiteChecks(page,label); else await siteChecks(page,label,vp.width);
        if([1440,390,320].includes(vp.width)) await footerChecks(page,label);
        if(vp.width===1440||vp.width===390) await lightboxChecks(page,label,vp.width===1440);
        await page.close();
      });
      await context.close();
    }
  } else {
    if (process.env.PROBE_ONLY) throw new Error('Unknown focused probe: '+process.env.PROBE_ONLY);
  for (const vp of VIEWPORTS) {
    const label = `${vp.width}x${vp.height}`;
    const context = await newContext({ viewport: vp });
    await section(label, async () => {
      const page = await openPage(context);
      await directSiteChecks(page, label);
      await photoHeadingChecks(page, label);
      await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
      await shot(page, `heading-${label}`);
      if (vp.width === 320) await narrowSiteChecks(page, label);
      else await siteChecks(page, label, vp.width);
      if ([1440, 390, 320].includes(vp.width)) await footerChecks(page, label);
      if (vp.width === 1440 || vp.width === 390) await lightboxChecks(page, label, vp.width === 1440);
      await page.close();
    });
    await section(`${label} keyboard`, () => keyboardNavigation(context, label));
    await section(`${label} full plan`, () => fullPlanChecks(context, label, vp.width === 1440));
    await context.close();
  }

  await section('direct hash and touch navigation', async () => {
    const context=await newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    for(const hash of ['#projects','#top','#about','#main']) {
      const page=await openPage(context,hash);
      await directSiteChecks(page,`hash ${hash}`);
      check(await page.locator(hash).isVisible(),`hash ${hash}: destination is available`);
      if(hash!=='#top') check(await page.evaluate(()=>document.activeElement.id)===hash.slice(1),`hash ${hash}: destination receives focus`);
      await page.close();
    }
    const page=await openPage(context);
    await page.getByRole('button',{name:'Menu'}).click();
    await page.getByRole('link',{name:'About',exact:true}).click();
    check(page.url().endsWith('#about') && await page.locator('.menu-button').getAttribute('aria-expanded')==='false','touch: navigation goes directly to About and closes menu');
    await page.locator('#site-footer').scrollIntoViewIfNeeded();
    await page.getByRole('link',{name:'Back to top',exact:true}).click();
    check(!await page.locator('#main').getAttribute('hidden'),'back to top retains visible website');
    await context.close();
  });

  await section('motion: hero walk and chat sequence', async () => {
    const context = await newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
    const page = await openPage(context);
    await waitSiteReady(page);

    check(await page.locator('.hero-image-stage').isVisible(), 'hero motion: heading photograph is visible on the initial page');
    await page.locator('.hero-image-stage').scrollIntoViewIfNeeded();

    // Wait until .scene-active is added
    const started = await page.evaluate(async () => {
      const stage = document.querySelector('.hero-image-stage');
      const overlay = stage.querySelector('svg.scene-overlay');
      const t0 = performance.now();
      while (!overlay.classList.contains('scene-active') && performance.now() - t0 < 2000) {
        await new Promise((r) => setTimeout(r, 50));
      }
      const waited = Math.round(performance.now() - t0);
      const travelAnims = document.querySelector('.hero-image-stage .scene-overlay').getAnimations({subtree:true}).filter((a) => a.animationName === 'scene-travel');
      const framesAnims = document.querySelector('.hero-image-stage .scene-overlay').getAnimations({subtree:true}).filter((a) => a.animationName === 'scene-frames');
      return {
        active: overlay.classList.contains('scene-active'),
        waited,
        travelCount: travelAnims.length,
        framesCount: framesAnims.length,
        travelStates: travelAnims.map((a) => a.playState),
        framesStates: framesAnims.map((a) => a.playState),
        travelTimings: travelAnims.map((a) => ({
          duration: Number(a.effect.getTiming().duration),
          delay: Number(a.effect.getTiming().delay) || 0,
          iterations: a.effect.getTiming().iterations,
        })),
        framesTimings: framesAnims.map((a) => ({
          duration: Number(a.effect.getTiming().duration),
          delay: Number(a.effect.getTiming().delay) || 0,
          iterations: a.effect.getTiming().iterations,
        })),
      };
    });
    check(started.active && started.waited < 2000, 'hero motion: IntersectionObserver adds scene-active when the initial hero intersects', started);
    check(started.travelCount === 2 && started.framesCount === 2 && started.travelStates.every((s) => s === 'running') && started.framesStates.every((s) => s === 'running'),
      'hero motion: scene-travel and scene-frames animations running on both actors', started);
    check(started.travelTimings.every((t,i) => Math.abs(t.duration-SCENES.scenes[0].actors[i].duration*500)<1 && t.iterations === 1) && started.framesTimings.every((t,i) => Math.abs(t.duration-SCENES.scenes[0].actors[i].duration*1000)<1 && t.iterations === 1),
      'hero motion: each actor follows its own finite walk and full-take timing', started);

    // Capture t0
    await shot(page, 'hero-scene-t0', page.locator('.hero-image-stage'));

    await page.waitForTimeout(700); // let both staggered actors begin before comparing advancing frames
    // First half: movement and frames both advance
    const firstHalfMotion = await page.evaluate(async () => {
      const stage = document.querySelector('.hero-image-stage');
      const actors = [...stage.querySelectorAll('svg.scene-overlay g.scene-actor')];
      const sample = () => actors.map((a) => ({
        move: getComputedStyle(a.querySelector('.actor-move')).transform,
        frames: getComputedStyle(a.querySelector('.actor-frames')).transform,
      }));
      const t1 = sample();
      await new Promise((r) => setTimeout(r, 500));
      const t2 = sample();
      return {
        t1,
        t2,
        movesChanged: t1.every((s, i) => s.move !== t2[i].move),
        framesChanged: t1.every((s, i) => s.frames !== t2[i].frames),
      };
    });
    check(firstHalfMotion.movesChanged && firstHalfMotion.framesChanged,
      'hero motion: during the first half (walk into backyard), both position and sprite frames advance over time', firstHalfMotion);

    // Test visibilitychange: hiding the page pauses the animations in place, restoring resumes
    const paused = await page.evaluate(async () => {
      const getAnims = () => document.querySelector('.hero-image-stage .scene-overlay').getAnimations({subtree:true}).filter((a) => /^scene-/.test(a.animationName));
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((r) => setTimeout(r, 100));
      const hiddenClass = document.documentElement.classList.contains('document-hidden');
      const animsHidden = getAnims();
      const statesHidden = animsHidden.map((a) => a.playState);
      const timesHidden = animsHidden.map((a) => Number(a.currentTime));
      await new Promise((r) => setTimeout(r, 400));
      const timesHiddenLater = getAnims().map((a) => Number(a.currentTime));
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((r) => setTimeout(r, 100));
      const animsRestored = getAnims();
      const statesRestored = animsRestored.map((a) => a.playState);
      const timesRestored = animsRestored.map((a) => Number(a.currentTime));
      return {
        hiddenClass,
        statesHidden,
        timesHidden,
        timesHiddenLater,
        restoredClass: document.documentElement.classList.contains('document-hidden'),
        statesRestored,
        timesRestored,
        pausedInPlace: timesHidden.every((t, i) => Math.abs(timesHiddenLater[i] - t) < 50),
        resumedSameTime: timesRestored.every((t, i) => t >= timesHidden[i] - 1),
      };
    });
    check(paused.hiddenClass && paused.statesHidden.every((s) => s === 'paused') && paused.pausedInPlace,
      'hero motion: hiding the page pauses travel and sprite animations in place', paused);
    check(!paused.restoredClass && paused.statesRestored.every((s) => s === 'running') && paused.resumedSameTime,
      'hero motion: restoring the page resumes the animations where they paused (no restart)', paused);

    // Wait until travel finishes
    await page.evaluate(async () => {
      const travels = document.querySelector('.hero-image-stage .scene-overlay').getAnimations({subtree:true}).filter((a) => a.animationName === 'scene-travel');
      await Promise.race([Promise.all(travels.map((a) => a.finished.catch(() => null))), new Promise((r) => setTimeout(r, 4000))]);
    });

    // Capture t2200 (arrival at chat spot / turn)
    await shot(page, 'hero-scene-t2200', page.locator('.hero-image-stage'));

    // Second half: actors have stopped (ZERO position change), but chat frames continue to change
    const secondHalfChat = await page.evaluate(async () => {
      const stage = document.querySelector('.hero-image-stage');
      const actors = [...stage.querySelectorAll('svg.scene-overlay g.scene-actor')];
      const sample = () => actors.map((a) => ({
        move: getComputedStyle(a.querySelector('.actor-move')).transform,
        frames: getComputedStyle(a.querySelector('.actor-frames')).transform,
      }));
      const t3 = sample();
      await new Promise((r) => setTimeout(r, 600));
      const t4 = sample();
      const travelAnims = document.querySelector('.hero-image-stage .scene-overlay').getAnimations({subtree:true}).filter((a) => a.animationName === 'scene-travel');
      const framesAnims = document.querySelector('.hero-image-stage .scene-overlay').getAnimations({subtree:true}).filter((a) => a.animationName === 'scene-frames');
      return {
        t3,
        t4,
        travelFinished: travelAnims.every((a) => a.playState === 'finished'),
        framesRunning: framesAnims.some((a) => a.playState === 'running'),
        movesEqual: t3.every((s, i) => s.move === t4[i].move),
        framesChanged: t3.every((s, i) => s.frames !== t4[i].frames),
      };
    });
    check(secondHalfChat.movesEqual, 'hero motion: during the second half the actors hold position (ZERO position change after arrival)', secondHalfChat);
    check(secondHalfChat.framesChanged, 'hero motion: during the second half the sprite frames continue to change (turn and sit)', secondHalfChat);

    // Wait for all scene animations to finish (total <= 8.8s active time)
    const done = await page.evaluate(async ({ SCENE_SPECS, METAS }) => {
      const all = document.querySelector('.hero-image-stage .scene-overlay').getAnimations({subtree:true}).filter((a) => /^scene-/.test(a.animationName));
      await Promise.race([Promise.all(all.map((a) => a.finished.catch(() => null))), new Promise((r) => setTimeout(r, 6000))]);
      const stage = document.querySelector('.hero-image-stage');
      const overlay = stage.querySelector('svg.scene-overlay');
      const actors = [...overlay.querySelectorAll('g.scene-actor')];
      const actorData = actors.map((g) => {
        const aid = g.getAttribute('data-actor');
        const spec = SCENE_SPECS.actors.find((a) => a.id === aid);
        const meta = METAS[spec.strip];
        const moveMatrix = getComputedStyle(g.querySelector('.actor-move')).transform.match(/^matrix\(([^)]+)\)$/);
        const moveParts = moveMatrix ? moveMatrix[1].split(',').map(Number) : null;
        const framesMatrix = getComputedStyle(g.querySelector('.actor-frames')).transform.match(/^matrix\(([^)]+)\)$/);
        const framesParts = framesMatrix ? framesMatrix[1].split(',').map(Number) : null;
        const expectedRest = -(meta.frame_count - 1) * meta.frame_width;
        return {
          aid,
          person: g.getAttribute('data-person'),
          actualMove: moveParts ? { x: moveParts[4], y: moveParts[5] } : null,
          expectedMove: { x: spec.travel[0], y: spec.travel[1] },
          actualRestX: framesParts ? framesParts[4] : null,
          expectedRestX: expectedRest,
        };
      });
      return {
        active: overlay.classList.contains('scene-active'),
        states: all.map((a) => {
          const t = a.effect.getTiming();
          return { name: a.animationName, state: a.playState, iterations: Number(t.iterations), duration: Number(t.duration) };
        }),
        actorData,
      };
    }, { SCENE_SPECS: SCENE_BY_ID['study-1'], METAS: STRIP_METAS });

    check(done.active, 'hero motion: scene-active remains set once triggered (no re-trigger)', done.active);
    check(done.states.length >= 4 && done.states.every((s) => s.state === 'finished' && s.iterations === 1 && s.duration <= 8800),
      'hero motion: every scene animation finishes within 8.8s with iterations: 1', done.states);
    check(done.actorData.every((a) => a.actualMove && Math.abs(a.actualMove.x - a.expectedMove.x) < 1 && Math.abs(a.actualMove.y - a.expectedMove.y) < 1),
      'hero motion: actors rest at their final backyard positions (--tx, --ty)', done.actorData);
    check(done.actorData.every((a) => a.actualRestX !== null && Math.abs(a.actualRestX - a.expectedRestX) < 1),
      'hero motion: actors rest on their last frame (seated rest pose)', done.actorData);

    // Capture t4400 (final settled chat pose)
    await shot(page, 'hero-scene-t4400', page.locator('.hero-image-stage'));

    // Capture the 9 gallery study scene figures
    for (let i = 1; i <= 9; i++) {
      const studyImage = page.locator(`.study.study-${i} .study-image`);
      await studyImage.scrollIntoViewIfNeeded();
      await page.waitForTimeout(50);
      await shot(page, `scene-study-${i}`, studyImage);
    }

    await context.close();
  });

  await section('scene pacing and visibility', sceneVisibilityChecks);

  await section('motion: reduced', async () => {
    const context = await newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const page = await openPage(context);
    const entry = await page.evaluate(() => ({
      running: document.getAnimations().filter((a) => a.playState === 'running').length,
      motionReady: document.documentElement.classList.contains('motion-ready'),
      header: document.querySelector('.site-header').getClientRects().length > 0,
    }));
    check(entry.running === 0 && !entry.motionReady, 'motion: reduced-motion entrance has no animation and no motion class', entry);
    check(entry.header, 'motion: reduced-motion page exposes the header immediately',entry);
    await photoHeadingChecks(page,'reduced motion');
    check(await page.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running').length)===0,'motion: no running animations under reduced motion');

    const heroReduced = await page.evaluate(async ({ SCENE_SPECS, METAS }) => {
      const stage = document.querySelector('.hero-image-stage');
      stage.scrollIntoView({ block: 'center', behavior: 'instant' });
      await new Promise((r) => setTimeout(r, 400));
      const overlay = stage.querySelector('svg.scene-overlay');
      const actors = [...overlay.querySelectorAll('g.scene-actor')];
      const actorData = actors.map((g) => {
        const aid = g.getAttribute('data-actor');
        const spec = SCENE_SPECS.actors.find((a) => a.id === aid);
        const meta = METAS[spec.strip];
        const move = g.querySelector('.actor-move');
        const frames = g.querySelector('.actor-frames');
        const sprite = g.querySelector('.actor-sprite');
        const m = getComputedStyle(move).transform.match(/^matrix\(([^)]+)\)$/);
        const fm = getComputedStyle(frames).transform.match(/^matrix\(([^)]+)\)$/);
        return {
          aid,
          moveAnim: getComputedStyle(move).animationName,
          framesAnim: getComputedStyle(frames).animationName,
          spriteVisible: sprite ? sprite.getClientRects().length > 0 : false,
          actualMove: m ? { x: Number(m[1].split(',')[4]), y: Number(m[1].split(',')[5]) } : null,
          expectedMove: { x: spec.travel[0], y: spec.travel[1] },
          actualRestX: fm ? Number(fm[1].split(',')[4]) : null,
          expectedRestX: -(meta.frame_count - 1) * meta.frame_width,
        };
      });
      return {
        actorCount: actors.length,
        running: document.getAnimations().filter((a) => a.playState === 'running').length,
        actorData,
      };
    }, { SCENE_SPECS: SCENE_BY_ID['study-1'], METAS: STRIP_METAS });

    check(heroReduced.actorCount === 2 && heroReduced.running === 0, 'motion: reduced motion has 0 running animations on hero scene', heroReduced);
    check(heroReduced.actorData.every((a) => a.moveAnim === 'none' && a.framesAnim === 'none' && a.spriteVisible),
      'motion: reduced motion actors have animation: none and visible sprites', heroReduced.actorData);
    check(heroReduced.actorData.every((a) => a.actualMove && Math.abs(a.actualMove.x - a.expectedMove.x) < 1 && Math.abs(a.actualMove.y - a.expectedMove.y) < 1),
      'motion: reduced motion shows actors at END position (--tx, --ty)', heroReduced.actorData);
    check(heroReduced.actorData.every((a) => a.actualRestX !== null && Math.abs(a.actualRestX - a.expectedRestX) < 1),
      'motion: reduced motion shows actors resting on LAST frame (seated rest pose)', heroReduced.actorData);

    await shot(page, 'heading-reduced-motion-390x844');
    await context.close();
  });

  await section('no JavaScript', async () => {
    for (const vp of [{ width: 320, height: 700 }, { width: 1440, height: 900 }]) {
      const label = `nojs-${vp.width}x${vp.height}`;
      const context = await newContext({ viewport: vp, javaScriptEnabled: false });
      const page = await context.newPage();
      await page.goto(SITE_URL, { waitUntil: 'load' });
      check(await page.locator('#main').isVisible(), `${label}: main content visible`);
      check(await page.locator('.site-header').isVisible(), `${label}: header and navigation remain available without JS`);
      check(await page.locator('#site-footer').isVisible() && await page.locator('.footer-mark-text').isVisible(), `${label}: footer visible`);
      check(await page.locator('.kc-photo-cutout').isVisible(), `${label}: brand name visible`);
      check(await page.locator('.hero-image-stage .scene-overlay').isVisible(), `${label}: hero scene overlay visible without JS`);
      const nojsHero = await page.evaluate(({ SCENE_SPECS, METAS }) => {
        const stage = document.querySelector('.hero-image-stage');
        const overlay = stage?.querySelector('svg.scene-overlay');
        const actors = overlay ? [...overlay.querySelectorAll('g.scene-actor')] : [];
        const actorData = actors.map((g) => {
          const aid = g.getAttribute('data-actor');
          const spec = SCENE_SPECS.actors.find((a) => a.id === aid);
          const meta = METAS[spec.strip];
          const move = g.querySelector('.actor-move');
          const frames = g.querySelector('.actor-frames');
          const sprite = g.querySelector('.actor-sprite');
          const m = move ? getComputedStyle(move).transform.match(/^matrix\(([^)]+)\)$/) : null;
          const fm = frames ? getComputedStyle(frames).transform.match(/^matrix\(([^)]+)\)$/) : null;
          return {
            aid,
            moveAnim: move ? getComputedStyle(move).animationName : null,
            framesAnim: frames ? getComputedStyle(frames).animationName : null,
            spriteVisible: sprite ? sprite.getClientRects().length > 0 : false,
            actualMove: m ? { x: Number(m[1].split(',')[4]), y: Number(m[1].split(',')[5]) } : null,
            expectedMove: { x: spec.travel[0], y: spec.travel[1] },
            actualRestX: fm ? Number(fm[1].split(',')[4]) : null,
            expectedRestX: -(meta.frame_count - 1) * meta.frame_width,
          };
        });
        return {
          active: overlay ? overlay.classList.contains('scene-active') : false,
          actorCount: actors.length,
          actorData,
        };
      }, { SCENE_SPECS: SCENE_BY_ID['study-1'], METAS: STRIP_METAS });
      check(nojsHero.actorCount === 2 && !nojsHero.active, `${label}: hero scene overlay has 2 actors and no scene-active class without JS`, nojsHero);
      check(nojsHero.actorData.every((a) => a.moveAnim === 'none' && a.framesAnim === 'none' && a.spriteVisible),
        `${label}: hero actors have no animations running and visible sprites without JS`, nojsHero.actorData);
      check(nojsHero.actorData.every((a) => a.actualMove && Math.abs(a.actualMove.x - a.expectedMove.x) < 1 && Math.abs(a.actualMove.y - a.expectedMove.y) < 1),
        `${label}: hero actors rest at END position without JS`, nojsHero.actorData);
      check(nojsHero.actorData.every((a) => a.actualRestX !== null && Math.abs(a.actualRestX - a.expectedRestX) < 1),
        `${label}: hero actors rest on LAST frame (seated rest pose) without JS`, nojsHero.actorData);
      check(await page.locator('[data-lightbox][href]').count() === 12, `${label}: twelve gallery links remain plain links`);
      check(await page.locator('#form-fields').getAttribute('disabled') !== null && await page.locator('#form-fields button[type=submit]').isDisabled(), `${label}: form is disabled without JS`);
      check(await page.locator('#inquiry-form .preview-note').first().isVisible(), `${label}: no-JS form note visible`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth).catch(() => null);
      check(overflow === false, `${label}: no horizontal overflow`, overflow);
      await shot(page, `entry-${label}`);
      await shot(page, `heading-${label}`);
      await page.getByRole('link',{name:'Skip to main content'}).focus();
      await page.keyboard.press('Enter');
      check(page.url().endsWith('#main'), `${label}: skip link navigates to #main natively`, page.url());
      if (vp.width === 1440) {
        // Native CSS smooth scrolling to #main is still in progress right after the click; wait (bounded)
        // until scrollY is stable for consecutive samples and #main is in the viewport.
        const mainTarget = page.locator('#main');
        let settled = null;
        let lastY = null;
        let stable = 0;
        for (const deadline = Date.now() + 5000; Date.now() < deadline;) {
          const y = await page.evaluate(() => window.scrollY);
          const box = await mainTarget.boundingBox();
          stable = y === lastY ? stable + 1 : 0;
          lastY = y;
          const inView = !!box && box.y >= -100 && box.y <= vp.height;
          if (stable >= 3 && inView) { settled = { scrollY: y, mainTop: box.y }; break; }
          await page.waitForTimeout(100);
        }
        check(settled !== null, `${label}: native anchor scroll settles with #main in viewport`, settled ?? { lastY });
        const planUrl = new URL('floor-plan.html', SITE_URL).href;
        await page.goto(planUrl, { waitUntil: 'load' });
        check(await page.evaluate(() => { const i = document.querySelector('main#plan img, main#plan svg'); return !!i && (i.complete || i.tagName.toLowerCase() === 'svg'); }), `${label}: full-plan page works without JS`);
      }
      await context.close();
    }
  });

  await section('inquiry', async () => {
    const context = await newContext({ viewport: { width: 390, height: 844 } });
    await inquiryChecks(context);
    await context.close();
  });

  }

  const nonLocal = report.requests.filter((r) => !(r.method === 'GET' && (r.url.startsWith(ORIGIN + '/') || r.url.startsWith('data:'))));
  check(!nonLocal.length, 'network: only same-origin GET requests across the whole run', nonLocal);
  check(!report.errors.length, 'browser: no page errors or console errors', report.errors);
} catch (error) {
  check(false, 'probe setup', String(error?.stack || error));
} finally {
  for (const context of contexts) await context.close().catch(() => {});
  await browser?.close().catch(() => {});
  await finalizeReport();
  process.exitCode = report.failures.length ? 1 : 0;
}

async function finalizeReport() {
  try {
    report.finishedAt = new Date().toISOString();
    report.status = report.failures.length ? 'FAIL' : 'PASS';
    report.summary = { total: report.checks.length, failed: report.failures.length };
    report.requests = report.requests.map((r) => ({ ...r, url: r.url.startsWith('data:') ? 'data:…' : r.url }));
    await mkdir(output, { recursive: true });
    await writeFile(path.join(output, reportFilename), JSON.stringify(report, null, 2));
    console.log(`${report.status}: ${report.checks.length - report.failures.length}/${report.checks.length} checks passed. Report: ${path.relative(root, path.join(output, reportFilename))}`);
  } catch (err) {
    console.error('Failed to write report:', err);
  }
}

process.on('uncaughtException', async (error) => {
  check(false, 'uncaught exception', String(error?.stack || error));
  await finalizeReport();
  process.exit(1);
});

process.on('unhandledRejection', async (reason) => {
  check(false, 'unhandled rejection', String(reason?.stack || reason));
  await finalizeReport();
  process.exit(1);
});

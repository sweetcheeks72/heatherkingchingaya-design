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

import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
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
const reportFilename = ({'hero-motion':'hero-motion-report.json','photo-heading':'photo-heading-report.json',layout:'layout-report.json','scene-visibility':'scene-visibility-report.json'})[process.env.PROBE_ONLY] || 'browser-report.json';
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
const EXPECTED_GALLERY = ["assets/web/film/rose-dining.webp", "assets/web/film/restaurant-booths.webp", "assets/web/film/back-entry.webp", "assets/web/film/sunken-living-room.webp", "assets/web/film/restaurant-window.webp", "assets/web/film/bedroom-terrace-sunny.webp", "assets/web/film/bedroom-artwork.webp", "assets/web/film/bathroom-wide.webp", "assets/web/film/restaurant-counter.webp", "assets/web/film/noel-living-room-soft.webp"];
const PRIVACY_COPY = ['an email to me opens with your details filled in.', 'Your details stay in this page until you choose to send.'];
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
  if (locator && await locator.evaluate((el) => !!el.closest('#kc-gallery-track'))) {
    // Part of the moving gallery: photograph the place where it is now instead of waiting for it to stand still.
    await locator.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }));
    const { x, y, width, height } = await locator.boundingBox(), view = page.viewportSize(), left = Math.max(0, x), top = Math.max(0, y);
    await page.screenshot({ path: file, clip: { x: left, y: top, width: Math.min(view.width, x + width) - left, height: Math.min(view.height, y + height) - top } });
  } else if (locator) await locator.screenshot({ path: file });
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
  fonts: document.fonts.check('400 16px Lato') && getComputedStyle(document.body).fontFamily.startsWith('Lato'),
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
  await page.waitForFunction(() => !document.querySelector('.kc-cafe-stage').matches('.is-whole, :has(canvas)'));
  const m = await page.evaluate(() => {
    const hero = document.querySelector('.kc-photo-hero'), stage = hero.querySelector('.kc-cafe-stage');
    const img = stage.querySelector('img'), cutout = stage.querySelector('.kc-photo-cutout'), text = cutout.querySelector('.kc-letters');
    const ir = img.getBoundingClientRect(), cr = cutout.getBoundingClientRect();
    return { letters:text.children.length, accessibleName:document.getElementById(hero.getAttribute('aria-labelledby'))?.textContent,
      first:document.querySelector('#main').firstElementChild===hero, imageLoaded:img.complete&&img.naturalWidth===1396, src:img.getAttribute('src'),
      paper:getComputedStyle(document.documentElement).getPropertyValue('--paper').trim(),
      left:cr.left, right:cr.right, width:cr.width, imageLeft:ir.left, imageWidth:ir.width, top:cr.top,imageTop:ir.top,
      textWidth:(() => { const s=cutout.cloneNode(false), g=text.cloneNode(true); s.append(cutout.querySelector('defs').cloneNode(true), g); cutout.after(s); const w=g.getBBox().width; s.remove(); return w; })()*cr.width/cutout.viewBox.baseVal.width, mask:cutout.querySelector('rect[mask]').getAttribute('mask'),
      maskHeight:Number(cutout.querySelector('rect[mask]').getAttribute('height')), baseline:164,
      pointerEvents:getComputedStyle(cutout).pointerEvents, ariaHidden:cutout.getAttribute('aria-hidden'), viewport:innerWidth };
  });
  check(m.first && m.letters===18 && m.accessibleName==='King Chingaya Design', `${label}: first content is the photo heading with a live accessible name`,m);
  check(m.imageLoaded && m.src==='assets/web/film/restaurant-window.webp' && Math.abs(m.imageLeft-m.left)<1 && Math.abs(m.imageWidth/m.width-1)<.01, `${label}: lettering mask and photograph share one aligned image stage`,m);
  check(Math.abs(m.left)<1 && Math.abs(m.right-m.viewport)<1 && m.textWidth<=m.width+2 && m.textWidth>m.width*.95, `${label}: complete uppercase name and photograph span the viewport`,m);
  check(m.mask==='url(#kc-letter-cutout)' && m.maskHeight<m.baseline && m.pointerEvents==='none' && m.ariaHidden==='true', `${label}: letter cutouts join the image and remain decorative`,m);
  check(m.paper==='#fbfff1', `${label}: background is ivory`,m.paper);
  const palette = await page.evaluate(() => {
    const style = (s) => getComputedStyle(document.querySelector(s));
    return {header:style('.site-header').backgroundColor, headerInk:style('.site-header').color,
      paper:style('html').backgroundColor, ink:style('body').color,
      process:style('.process').backgroundColor, services:style('.services').backgroundColor, invitation:style('.kc-inquiry-cta').backgroundColor,
      footer:style('footer').backgroundColor, button:style('.solid-button').backgroundColor,
      buttonText:style('.solid-button').color};
  });
  check(palette.header===palette.paper && palette.headerInk==='rgb(60, 55, 68)', `${label}: ivory navigation continues the page with graphite text`,palette);
  check(palette.ink==='rgb(60, 55, 68)' && palette.paper==='rgb(251, 255, 241)' && palette.process===palette.paper && palette.services===palette.paper && palette.invitation==='rgb(169, 177, 143)' && palette.footer==='rgb(60, 55, 68)' && palette.button==='rgb(60, 55, 68)', `${label}: owner palette: ivory page, sage invitation band, graphite text, footer and primary actions`,palette);
  check([palette.paper,palette.process,palette.services,palette.invitation].every(bg=>contrastRatio(palette.ink,bg)>=4.5) && contrastRatio(palette.buttonText,palette.footer)>=4.5 && contrastRatio(palette.buttonText,palette.button)>=4.5, `${label}: body and primary action text retain AA contrast`,palette);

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
        const href = aEl.querySelector('.actor-frames')?.dataset.strip || '';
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
    for (const fig of document.querySelectorAll(".study:not([data-clone])")) {
      const sid = [...fig.classList].find(c=>/^study-\d+$/.test(c));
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
          const href = aEl.querySelector('.actor-frames')?.dataset.strip || '';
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

    // Strip load check: every web segment loads at its declared size and an actor's segments tile its strip.
    const stripLoads = await Promise.all([...document.querySelectorAll('.actor-frames')].map(async (frames) => {
      const meta = METAS_MAP[frames.dataset.strip];
      const images = [...frames.querySelectorAll('image')];
      const size = (el, name) => Number(el.getAttribute(name));
      const loads = await Promise.all(images.map((el) => new Promise((resolve) => {
        const probe = new Image();
        probe.onload = () => resolve(probe.naturalWidth === size(el, 'width') && probe.naturalHeight === size(el, 'height'));
        probe.onerror = () => resolve(false);
        probe.src = el.getAttribute('href') || el.dataset.segment;
      })));
      let x = 0;
      const tiled = images.every((el) => { const ok = size(el, 'x') === x; x += size(el, 'width'); return ok; });
      return { href: frames.dataset.strip, ok: !!meta && loads.every(Boolean) && tiled && x === meta.strip_width };
    }));

    return { hero: heroDetails, gallery: galleryDetails, stripLoads };
  }, { SCENES_DEF: SCENES, METAS_MAP: STRIP_METAS });

  note(label, { sceneData: { hero: { ...sceneData.hero, actors: sceneData.hero.actors.length }, galleryCount: sceneData.gallery.length } });

  // Hero checks
  check(sceneData.hero.src === 'assets/brief/architectural-model.webp' && sceneData.hero.loaded, `${label}: hero image uses architectural-model.webp, loaded`, sceneData.hero.src);
  check(sceneData.hero.capTexts.length===0, `${label}: hero captions removed`, sceneData.hero.capTexts);
  check(sceneData.hero.present && sceneData.hero.sceneId === 'study-1', `${label}: hero scene overlay present with study-1 scene configuration`);
  check(sceneData.hero.ariaHidden === 'true' && sceneData.hero.aspect === 'xMidYMid slice', `${label}: hero overlay is aria-hidden and uses xMidYMid slice`);
  check(sceneData.hero.viewBoxMatchesRaster && sceneData.hero.overlayMatchesImage, `${label}: hero overlay matches image viewBox 1800x1092 and covers the image box`);
  check(sceneData.hero.actorCount === 2, `${label}: hero scene has exactly 2 actors (Nathan and Carla)`, sceneData.hero.actorCount);
  check(sceneData.hero.actors.every((a) => a.metaFound && a.hasMove && a.hasFrames && a.hasSprite && a.hasImage && a.hasShadow), `${label}: hero actors have sprites, strip images, shadows and known metadata`);
  check(sceneData.hero.actors.every((a,i) => a.framesVar === 160 && a.sceneSec === SCENES.scenes[0].actors[i].duration && a.delaySec === SCENES.scenes[0].actors[i].delay && Math.abs(a.moveSec-a.sceneSec*.5)<.01 && a.sceneSec+a.delaySec<=8.801), `${label}: hero actors have 160 frames with individual duration/delay, half-take walk and final hold within 8.8s`, sceneData.hero.actors.map((a) => [a.framesVar, a.sceneSec, a.moveSec]));
  check(sceneData.hero.actors.every((a) => a.bodySourcePx >= 75 && a.bodySourcePx <= 115), `${label}: hero figures are believable adults in source pixels`, sceneData.hero.actors.map((a) => a.bodySourcePx));

  // Owner-approved replacement: Noel interior replaces the gallery model; hero checks above remain.
  check(sceneData.gallery.length === 10 && sceneData.gallery.every(g=>!g.present && g.actorCount===0), `${label}: all gallery interiors are free of people overlays`);
  // Strip loads
  check(sceneData.stripLoads.length >= 2 && sceneData.stripLoads.every((s) => s.ok), `${label}: all rendered scene strips load at declared dimensions`, sceneData.stripLoads);
}

async function siteChecks(page, label, width) {
  await eagerImages(page);

  // Scenes first, before any other gallery scrolling, so every observer trigger is exercised here rather than as a side effect.
  await sceneChecks(page, label);

  // Scroll through all twelve studies to trigger real reveal/load
  const studiesCount = await page.locator('.featured-studies .study:not([data-clone])').count();
  for (let i = 0; i < studiesCount; i++) {
    // The gallery keeps moving, so the tool's own wait for a still element would never end.
    await page.locator('.featured-studies .study:not([data-clone])').nth(i).evaluate((el) => el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' }));
    await page.waitForTimeout(50);
  }
  await page.waitForFunction(() => {
    const studies = [...document.querySelectorAll('.featured-studies .study:not([data-clone])')];
    return studies.every((s) => s.classList.contains('is-visible') || !document.documentElement.classList.contains('motion-ready'));
  }, null, { timeout: 4000 }).catch(() => {});

  const g = await geometry(page);
  check(g.scrollWidth <= g.clientWidth, `${label}: site has no horizontal overflow`, { scrollWidth: g.scrollWidth, clientWidth: g.clientWidth });
  check(!g.brokenAnchors.length, `${label}: no broken anchors`, g.brokenAnchors);
  check(!g.smallTargets.length, `${label}: site controls are at least 44px`, g.smallTargets);
  check(g.fonts, `${label}: bundled Lato body font active`);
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
  check(JSON.stringify(headings.titles) === JSON.stringify(['Design Philosophy','Gallery', 'About Heather','Working Together','Services']),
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

  await ownerRequestChecks(page, label);
  await page.evaluate(() => document.querySelectorAll('.accordion details').forEach((d) => { d.open = true; }));
  const expanded = await geometry(page);
  check(expanded.scrollWidth <= expanded.clientWidth, `${label}: expanded accordions do not overflow`);
  await page.evaluate(() => document.querySelectorAll('.accordion details').forEach((d) => { d.open = false; }));
}

async function checkGalleryLayout(page, label, width) {
  const gallery = await page.locator('[data-lightbox]').evaluateAll(links => ({
    hrefs:links.map(a=>a.getAttribute('href')),
    frames:links.map(a=>{const r=a.getBoundingClientRect();return {w:r.width,h:r.height}}),
    loaded:links.map(a=>{const i=a.querySelector('img');return i.complete&&i.naturalWidth>0})
  }));
  check(JSON.stringify(gallery.hrefs)===JSON.stringify(EXPECTED_GALLERY), `${label}: ten approved images in order`,gallery.hrefs);
  check(gallery.loaded.every(Boolean), `${label}: all images loaded`);
  check(gallery.frames.every(r=>Math.abs(r.w/r.h-.8)<.01), `${label}: uniform 4:5 frames`);
  const layout=await page.locator('#kc-gallery-track').evaluate(t=>{const c=t.firstElementChild.getBoundingClientRect(),gap=parseFloat(getComputedStyle(t).gap);return{count:(t.clientWidth+gap)/(c.width+gap),gap}});
  check(width>900?Math.abs(layout.count-3)<.01:width>650?Math.abs(layout.count-2)<.01:layout.count>1&&layout.count<1.3,`${label}: responsive gallery columns`,layout);
  check(layout.gap>=18,`${label}: white space between images`);
  check(await page.locator('.study figcaption,.image-open,#kc-gallery-prev,#kc-gallery-next,#kc-gallery-toggle').count()===0,`${label}: image-only gallery without old controls`);
  check(await page.locator('.site-header').evaluate(e=>Math.abs(e.getBoundingClientRect().top)<1),`${label}: sticky header`);
  check(await page.locator('[data-clone] a').evaluateAll(a=>a.every(e=>e.tabIndex===-1)),`${label}: visual loop copies do not duplicate keyboard stops`);
  check(await page.locator('[data-clone]').evaluateAll(a=>a.every(e=>getComputedStyle(e).opacity==='1')),`${label}: loop copies remain visible`);
  return gallery;
}

// 320px: narrow site checks with gallery scroll, collision checks, and top-clipping.
async function narrowSiteChecks(page, label) {
  await eagerImages(page);
  await sceneChecks(page, label);
  const studiesCount = await page.locator('.featured-studies .study:not([data-clone])').count();
  for (let i = 0; i < studiesCount; i++) {
    await page.locator('.featured-studies .study:not([data-clone])').nth(i).evaluate((el) => el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' }));
    await page.waitForTimeout(50);
  }
  await page.waitForFunction(() => {
    const studies = [...document.querySelectorAll('.featured-studies .study:not([data-clone])')];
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
    const items = [...inner.querySelectorAll('a, button, .socials > span')].map((el) => {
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
    const glyph = text.querySelector('svg text');
    const glyphs = glyph.getBoundingClientRect();
    const lines = 1;
    const colours = [getComputedStyle(glyph).fill];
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
  check(f.glyphWidth >= 0.96 * f.vw, `${label}: footer mark stretches across the page`, { width: f.glyphWidth, vw: f.vw });
  check(f.colours.every(c=>c==='rgb(251, 255, 241)'), `${label}: footer mark is ivory on the dark brand background`, f.colours);
  check(f.innerBottom <= f.wrapTop + 1, `${label}: contact/nav block sits above the mark`, { innerBottom: f.innerBottom, wrapTop: f.wrapTop });
  const hidden = f.items.filter((i) => !i.inViewportX || !i.insideFooter || !i.aboveMark || i.notOverlapped === false);
  const contacts = await page.locator('#site-footer .socials>a').evaluateAll((links) => links.map((a) => getComputedStyle(a).textDecorationLine));
  check(contacts.length === 3 && contacts.every((line) => line === 'none') && !(await page.locator('#site-footer button').count()), `${label}: footer links have no underline and there is no motion button`, contacts);
  check(f.items.length === 4 && !hidden.length, `${label}: footer monogram and contacts fully visible and unobstructed`, hidden.length ? hidden : f.items.length);
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  await shot(page, `footer-viewport-${label}`);
  await shot(page, `footer-${label}`, page.locator('#site-footer'));
}

// Requests of 23 December 2026: menu always across the top, rectangular photographs, one mirrored pair of glass panels.
async function ownerRequestChecks(page, label) {
  const m = await page.evaluate(() => {
    scrollTo({ top: 0, behavior: 'instant' });
    const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
    const links = [...document.querySelectorAll('.site-nav a')], header = box(document.querySelector('.site-header'));
    const text = links.map((a) => { const range = document.createRange(); range.selectNodeContents(a); return { name: a.innerText.trim(), ...box(a), textLeft: range.getBoundingClientRect().left, textRight: range.getBoundingClientRect().right }; });
    const square = [...document.querySelectorAll('.kc-cafe-stage, .kc-cafe-stage img, .kc-editorial-image, .kc-editorial-image img, .kc-drawing, .kc-drawing img, .kc-hero-art, .kc-hero-art > img, .study-image, .study-image > img')].filter((el) => getComputedStyle(el).borderRadius !== '0px' || getComputedStyle(el).clipPath !== 'none').map((el) => el.className || el.src);
    const pair = ['process', 'services'].map((id) => { const s = document.getElementById(id), g = s.querySelector('.kc-glass'), c = getComputedStyle(g); return { section: box(s), glass: box(g), padding: c.padding, radius: c.borderRadius, background: c.backgroundImage, heading: getComputedStyle(s.querySelector('h2')).fontSize }; });
    const portrait = document.querySelector('#about .kc-editorial-image img'), copy = document.querySelector('#about .kc-editorial-copy');
    return { header, text, square, pair, portrait: { src: portrait.getAttribute('src'), ...box(portrait) }, copy: box(copy), vw: innerWidth };
  });
  const apart = m.text.every((a, i) => m.text.every((b, k) => k <= i || a.textRight + 4 <= b.textLeft || b.textRight + 4 <= a.textLeft || a.bottom <= b.top + 1 || b.bottom <= a.top + 1));
  check(m.text.length === 7 && new Set(m.text.map((l) => l.top)).size === 1 && apart && m.text.every((l) => l.height >= 44 && l.left >= 0 && l.right <= m.vw + 1 && l.bottom <= m.header.bottom + 1) && m.header.height <= (m.vw <= 560 ? 56 : 110) && await page.locator('.site-header button').count() === 0,
    `${label}: all seven menu links are displayed on one line across the top without a drop-down`, { header: m.header, links: m.text });
  check(!m.square.length, `${label}: photographs are rectangular`, m.square);
  const [a, b] = m.pair;
  check(a.padding === b.padding && a.radius === b.radius && a.background === b.background && a.heading === b.heading && Math.abs(a.glass.width - b.glass.width) < 1
    && Math.abs((a.glass.left - a.section.left) - (b.section.right - b.glass.right)) < 1.5 && (m.vw <= 860 || b.glass.left > a.glass.left + 100), `${label}: Services mirrors Working Together`, m.pair);
  check(m.portrait.src.includes('heather-king-chingaya') && (m.vw <= 650 || (m.portrait.top < m.copy.bottom && m.portrait.bottom > m.copy.top)), `${label}: Heather's portrait is beside About Heather`, m.portrait);
}

// Text on the see-through panels must stay readable over whatever part of the photo lies behind it.
async function glassContrastChecks(vp) {
  const context = await newContext({ viewport: vp, reducedMotion: 'reduce' });
  const page = await context.newPage(); await page.goto(SITE_URL, { waitUntil: 'load' });
  await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.querySelectorAll('.kc-scene img')].map((i) => { i.loading = 'eager'; return i.decode(); })); });
  await page.addStyleTag({ content: '.site-header,.skip-link{visibility:hidden}.probe-hide *{color:transparent!important;border-color:transparent!important}.probe-hide .plus{visibility:hidden}' });
  for (const id of ['process', 'services']) for (const open of [false, true]) {
    const lines = await page.evaluate(([id, open]) => {
      document.querySelectorAll('.kc-scene details').forEach((d) => { d.open = open; });
      const glass = document.querySelector(`#${id} .kc-glass`), o = glass.getBoundingClientRect(), out = [];
      const walker = document.createTreeWalker(glass, NodeFilter.SHOW_TEXT);
      for (let n; (n = walker.nextNode());) {
        if (!n.data.trim() || (!open && n.parentElement.closest('.accordion-body'))) continue;
        const range = document.createRange(); range.selectNodeContents(n);
        for (const r of range.getClientRects()) out.push({ text: n.data.trim().slice(0, 24), x: r.x - o.x, y: r.y - o.y, w: r.width, h: r.height, ow: o.width, ink: getComputedStyle(n.parentElement).color });
      }
      glass.classList.add('probe-hide'); return out;
    }, [id, open]);
    const glass = page.locator(`#${id} .kc-glass`); await glass.scrollIntoViewIfNeeded();
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 200)))));
    const png = (await glass.screenshot()).toString('base64');
    const worst = await page.evaluate(async ([png, lines, id]) => {
      document.querySelector(`#${id} .kc-glass`).classList.remove('probe-hide');
      const image = new Image(); image.src = `data:image/png;base64,${png}`; await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }), ctx = canvas.getContext('2d', { willReadFrequently: true }); ctx.drawImage(image, 0, 0);
      const lum = (r, g, b) => [r, g, b].reduce((s, v, i) => { v /= 255; return s + [.2126, .7152, .0722][i] * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); }, 0);
      const k = image.width / lines[0].ow;
      return lines.map((l) => {
        const d = ctx.getImageData(Math.max(0, l.x * k), Math.max(0, l.y * k), Math.max(1, l.w * k), Math.max(1, l.h * k)).data, all = [];
        for (let i = 0; i < d.length; i += 20) all.push(lum(d[i], d[i + 1], d[i + 2]));
        all.sort((a, b) => a - b); const ink = lum(...l.ink.match(/[\d.]+/g).slice(0, 3).map(Number));
        const ratio = (v) => (Math.max(v, ink) + .05) / (Math.min(v, ink) + .05), cut = Math.floor(all.length / 50);
        return { text: l.text, ratio: Math.round(100 * Math.min(ratio(all[cut]), ratio(all[all.length - 1 - cut]))) / 100 };
      }).sort((a, b) => a.ratio - b.ratio)[0];
    }, [png, lines, id]);
    check(worst.ratio >= 4.5, `glass ${vp.width}: ${id} text ${open ? 'opened' : 'closed'} keeps 4.5:1 over the photo`, worst);
  }
  // The heron and the tables, the right half of the drawing, stay clear of the panel.
  const art = await page.evaluate(() => { const i = document.querySelector('.kc-drawing img').getBoundingClientRect(), g = document.querySelector('#process .kc-glass').getBoundingClientRect(), s = document.querySelector('#process').getBoundingClientRect(); return { heron: i.left + i.width * .56, panel: g.right, right: i.right, width: innerWidth, top: i.top - s.top, bottom: i.bottom - s.top, panelTop: g.top - s.top }; });
  check(art.right <= art.width && art.top >= 0 && (vp.width > 860 ? art.heron > art.panel : vp.width > vp.height || art.panelTop > art.bottom - 40), `glass ${vp.width}: the drawing is shown beside or above the Working Together panel`, art);
  await context.close();
}

// Small and enlarged-text situations around the always-displayed menu and the stacked scenes.
async function smallScreenChecks() {
  const context = await newContext({ viewport: { width: 844, height: 390 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  for (const id of ['process', 'services']) {
    await page.goto(`${SITE_URL}#${id}`, { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready.then(() => true)); await page.waitForTimeout(300);
    const y = await page.evaluate((s) => document.querySelector(`#${s} h2`).getBoundingClientRect().bottom, id);
    check(y > 0 && y <= 390, `small screens: a phone held sideways opens #${id} with its heading in view`, y);
  }
  for (const [width, scale] of [[320, 1.25], [320, 2], [360, 1.5], [360, 2], [390, 2]]) {
    await page.setViewportSize({ width, height: 844 }); await page.goto(SITE_URL, { waitUntil: 'load' });
    const links = await page.evaluate(async (scale) => {
      await document.fonts.ready;
      const all = [...document.querySelectorAll('.site-header *')].map((el) => [el, parseFloat(getComputedStyle(el).fontSize)]);
      all.forEach(([el, size]) => el.style.setProperty('font-size', `${size * scale}px`, 'important'));
      return [...document.querySelectorAll('.site-nav a')].map((a) => { const r = a.getBoundingClientRect(); return [a.textContent.trim(), Math.round(r.left), Math.round(r.right)]; });
    }, scale);
    check(links.length === 7 && links.every(([, left, right]) => left >= 0 && right <= width) && await page.evaluate(() => new Promise((done) => setTimeout(() => done(parseFloat(document.documentElement.style.scrollPaddingTop) >= document.querySelector('.site-header').offsetHeight + 16), 100))), `small screens: links stop below the menu and every menu link stays on a ${width}px screen with text at ${scale * 100}%`, links);
  }
  // One line at every width, with a clear space between the names, on both pages.
  for (const path of ['', 'start-a-project.html']) {
    await page.goto(`${SITE_URL}${path}`, { waitUntil: 'load' }); const wrong = [];
    for (const width of [320, 340, 360, 375, 390, 414, 430, 480, 560, 561, 600, 640, 700, 800, 801, 900, 1050, 1051, 1200, 1600]) {
      await page.setViewportSize({ width, height: 844 });
      const row = await page.evaluate(async () => {
        await document.fonts.ready;
        const names = [...document.querySelectorAll('.site-nav a')].map((a) => { const range = document.createRange(); range.selectNodeContents(a); const r = range.getBoundingClientRect(); return { name: a.innerText.trim(), left: r.left, right: r.right, height: r.height, top: a.getBoundingClientRect().top, tall: a.getBoundingClientRect().height, wide: a.getBoundingClientRect().width }; });
        return { names, size: parseFloat(getComputedStyle(document.querySelector('.site-nav a')).fontSize), images: document.querySelectorAll('.site-header img').length, sideways: document.documentElement.scrollWidth > innerWidth };
      });
      const n = row.names;
      if (n.length !== 7 || new Set(n.map((a) => a.top)).size !== 1 || n.some((a, i) => a.left < 6 || a.right > width - 6 || a.height > 30 || a.tall < 44 || a.wide < 24 || (i && a.left - n[i - 1].right < 5)) || row.size < 11.5 || row.images || row.sideways) wrong.push({ width, ...row });
    }
    check(!wrong.length, `small screens: the menu of ${path || 'the home page'} is one line at every width from 320 to 1600px, without a logo`, wrong[0]);
  }
  // Very long answers in any script are shortened to fit the email; a short note stays whole and an empty one is not called long.
  for (const note of ['I like blue.', '']) {
    await page.goto(`${SITE_URL}start-a-project.html`, { waitUntil: 'load' });
    const draft = await page.evaluate((note) => {
      const links = []; addEventListener('click', (e) => { const a = e.target.closest?.('a[href^="mailto:"]'); if (a) { links.push(a.href); e.preventDefault(); } }, true);
      document.querySelectorAll('#form-fields input[type=checkbox], [name=projectType][value=Commercial]').forEach((box) => { if (!box.checked) box.click(); });
      const fill = { 'rooms-commercial': '木'.repeat(200), 'rooms-other': '石'.repeat(200), budget: '金'.repeat(100), name: '🌿'.repeat(75), email: 'a@b.co', location: '街'.repeat(200), details: note };
      for (const [id, value] of Object.entries(fill)) document.getElementById(id).value = value;
      for (let i = 0; i < 3; i++) document.querySelector('#form-fields button[type=submit]').click(); const summary = document.querySelector('#review-summary').innerText;
      document.querySelector('#confirm-inquiry').click();
      return { href: links[0], summary, status: document.querySelector('#delivery-status').textContent };
    }, note);
    const body = new URL(draft.href).searchParams.get('body');
    check(draft.href.length <= 1900 && body.includes(`Space notes: ${note || 'Not specified'}\r\n`) && body.includes('Patio/deck') && draft.summary.includes('石'.repeat(200)) && draft.status.includes('Some answers were too long') , `inquiry: long answers fit the email and ${note ? 'a short note stays whole' : 'an empty note stays empty'}`, { length: draft.href.length, body, status: draft.status });
  }
  await context.close();
}

// A tap, or closing a photo that was opened by touch, must not stop the gallery for good.
async function galleryTouchChecks() {
  const context = await newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.goto(SITE_URL, { waitUntil: 'load' });
  await page.locator('#kc-gallery-track').evaluate((track) => track.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const position = () => page.locator('#kc-gallery-track').evaluate((track) => track.scrollLeft);
  const moves = async () => { const from = await position(); return page.waitForFunction((x) => Math.abs(document.querySelector('#kc-gallery-track').scrollLeft - x) > 20, from, { timeout: 6000 }).then(() => true, () => false); };
  check(await moves(), 'gallery touch: scrolls by itself');
  const touch = await context.newCDPSession(page);
  // Two fingers, one beside the gallery: lifting the one on the photo first must not leave the gallery waiting.
  const title = await page.locator('#work-title').evaluate((h) => { h.scrollIntoView({ block: 'start', behavior: 'instant' }); const r = h.getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; });
  const photoY = await page.locator('#kc-gallery-track').evaluate((t) => t.getBoundingClientRect().top + 60);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...title, id: 0 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...title, id: 0 }, { x: 200, y: photoY, id: 1 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ ...title, id: 0 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  check(await moves(), 'gallery touch: goes on after two fingers of which one was beside it');
  await page.locator('#kc-gallery-track').evaluate((track) => track.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 150, y: 422 }] });
  await page.waitForTimeout(200); const held = await position(); await page.waitForTimeout(2000);
  check(Math.abs(await position() - held) < 1, 'gallery touch: stays still under a resting finger');
  await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  check(await moves(), 'gallery touch: scrolls again once the finger is lifted');
  // Scrolling the page with a finger that starts on a photo does not stop the gallery.
  const paged = await page.locator('#kc-gallery-track').evaluate(async (track) => {
    const touch = (y) => new Touch({ identifier: 7, target: track.children[1], clientX: 150, clientY: y }), send = (type, touches) => track.children[1].dispatchEvent(new TouchEvent(type, { bubbles: true, touches, changedTouches: touches }));
    send('touchstart', [touch(300)]); send('touchmove', [touch(280)]);
    const from = track.scrollLeft; await new Promise((done) => setTimeout(done, 700)); const moved = track.scrollLeft - from; send('touchend', []); return moved;
  });
  check(paged > 8, 'gallery touch: keeps moving while a finger scrolls the page', paged);
  // A swipe is followed, not fought: the gallery carries on from where the swipe ended.
  const before = await position(); await page.locator('#kc-gallery-track').evaluate((track) => { track.scrollLeft += 500; }); await page.waitForTimeout(300);
  const swiped = await position(); check(Math.abs(swiped - before - 500) < 60 && await moves() && await position() > swiped, 'gallery touch: carries on from where a swipe ended', { before, swiped });
  await page.touchscreen.tap(150, 422); await page.locator('#study-viewer[open]').waitFor();
  await page.locator('.viewer-close').tap(); await page.waitForFunction(() => !document.querySelector('#study-viewer').open);
  check(await moves(), 'gallery touch: scrolls again after a photo was opened and closed');
  // Browsers on iPhone and iPad can report where the track was a moment ago; that lag must not be taken for a swipe.
  await page.locator('#kc-gallery-track').evaluate((track) => {
    const own = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollLeft'); const past = [[0, own.get.call(track)]];
    window.shownScroll = () => own.get.call(track);
    Object.defineProperty(track, 'scrollLeft', { set(v) { own.set.call(track, v); past.push([performance.now(), v]); }, get() { const then = performance.now() - 100; while (past.length > 1 && past[1][0] <= then) past.shift(); return Math.trunc(past[0][1]); } });
  });
  await page.waitForTimeout(1500); const lagged = await page.evaluate(() => window.shownScroll()); await page.waitForTimeout(3000);
  check(Math.abs(await page.evaluate(() => window.shownScroll()) - lagged) > 40, 'gallery touch: keeps scrolling when the browser reports its position late');
  await context.close();
}

// A second click at the same spot within half a second is ignored on purpose, so a check waits like a reader would.
const turnPage = async (page) => { await page.waitForTimeout(520); await page.click('#form-next'); };
const nextPage = async (page, title) => { await turnPage(page); check(await page.locator('#form-page-title').innerText() === title, `inquiry pages: ${title} opens`); };

// Three pages: how far along you are, going back without losing anything, and the keyboard.
async function inquiryPagesChecks() {
  for (const width of [320, 1440]) {
    const context = await newContext({ viewport: { width, height: 800 }, reducedMotion: 'reduce' }), page = await context.newPage(), label = `inquiry pages ${width}`;
    await page.goto(new URL('start-a-project.html', SITE_URL).href, { waitUntil: 'load' });
    const state = () => page.evaluate(() => { const q = (s) => document.querySelector(s), t = q('#form-page-title').getBoundingClientRect(), bar = q('#form-progress'); return {
      title: q('#form-page-title').innerText, done: bar.value, of: bar.max, named: bar.getAttribute('aria-labelledby') === 'form-page-title', barWide: bar.getBoundingClientRect().width, open: [...document.querySelectorAll('.form-page')].map((p) => p.getClientRects().length > 0), back: q('#form-back').getClientRects().length > 0, button: q('#form-next').innerText.trim(),
      focus: document.activeElement.id, clear: t.top >= q('.site-header').getBoundingClientRect().bottom && t.bottom <= innerHeight, sideways: document.documentElement.scrollWidth > innerWidth, small: [...document.querySelectorAll('#form-fields button')].filter((b) => b.getClientRects().length && b.getBoundingClientRect().height < 44).length }; });
    const is = (s, n) => s.title.startsWith(`Page ${n} of 3: `) && s.done === n && s.of === 3 && s.named && s.barWide > 200 && s.open.every((o, i) => o === (i === n - 1)) && s.back === (n > 1) && s.button.startsWith(n === 3 ? 'Review inquiry' : 'Next') && !s.sideways && !s.small;
    let s = await state(); check(is(s, 1), `${label}: opens on page 1 of 3`, s);
    await turnPage(page); check((await state()).title.startsWith('Page 1') && await page.locator('#form-error').isVisible(), `${label}: an unanswered required question keeps page 1 open`);
    await page.locator('[name=projectType][value=Residential]').check(); await page.fill('#name', 'Reviewer'); await page.fill('#email', 'review@example.com');
    await page.press('#email', 'Enter'); s = await state(); check(is(s, 2) && s.focus === 'form-page-title' && s.clear, `${label}: Enter opens page 2 at its heading`, s);
    await page.locator('[name=rooms][value=Bedroom]').check(); await shot(page, `inquiry-page2-${width}`);
    await turnPage(page); s = await state(); check(is(s, 3) && s.clear, `${label}: page 3`, s);
    await page.fill('#budget', 'Not sure yet'); await page.click('#form-back'); s = await state(); check(is(s, 2) && s.focus === 'form-page-title' && await page.locator('[name=rooms][value=Bedroom]').isChecked(), `${label}: Back keeps the answers`, s);
    await page.goBack(); check(is(await state(), 3) && await page.inputValue('#budget') === 'Not sure yet', `${label}: the browser's Back returns to the page seen before`);
    await page.goBack(); await page.goBack(); check(is(await state(), 1) && await page.inputValue('#name') === 'Reviewer', `${label}: and on to page 1, still on this site`);
    await page.fill('#name', ''); for (let i = 0; i < 2; i++) await page.goForward(); await turnPage(page);
    s = await state(); check(is(s, 1) && s.focus === 'name' && await page.locator('#form-error').isVisible(), `${label}: something missing on an earlier page opens that page`, s);
    await page.fill('#name', 'Reviewer'); for (let i = 0; i < 3; i++) await turnPage(page);
    check(await page.locator('#review-panel').isVisible() && await page.locator('#form-fields').isHidden(), `${label}: the last look follows page 3`);
    await page.click('#edit-inquiry'); check(is(await state(), 3), `${label}: Edit details returns to page 3`);
    // The form as the first page of a tab, reloaded on page 2: Back still turns the pages of the new start; so it does after the skip link.
    const tab = await context.newPage(); const fill = async () => { await tab.locator('[name=projectType][value=Residential]').check(); await tab.fill('#name', 'Reviewer'); await tab.fill('#email', 'review@example.com'); await turnPage(tab); };
    const titleIs = (n) => tab.waitForFunction((n) => document.querySelector('#form-page-title').innerText.startsWith(`Page ${n} of 3`), n, { timeout: 3000 }).then(() => true, () => false);
    // Replacing the empty start page leaves nothing before the form, as when a link opens a new tab.
    await tab.evaluate((url) => location.replace(url), new URL('start-a-project.html', SITE_URL).href).catch(() => {}); await tab.waitForURL('**/start-a-project.html'); check(await tab.evaluate(() => history.length) === 1, `${label}: the form is the first page of the tab`);
    await fill(); await tab.reload(); await tab.evaluate(() => history.back()); await tab.waitForTimeout(200); await fill();
    check(await titleIs(2) && (await tab.evaluate(() => history.back()), await titleIs(1)), `${label}: Back works after a reload in a new tab`);
    await turnPage(tab); await tab.locator('.skip-link, a[href="#main"]').first().focus(); await tab.keyboard.press('Enter'); await tab.waitForTimeout(150); await turnPage(tab);
    check(await titleIs(3) && (await tab.evaluate(() => history.back()), await titleIs(2)), `${label}: Back works after the skip link`); await tab.close();
    // Reloading starts afresh; the browser's Back then leaves the form instead of opening pages from before.
    await page.goto(SITE_URL); await page.goto(new URL('start-a-project.html', SITE_URL).href); await page.locator('[name=projectType][value=Residential]').check(); await page.fill('#name', 'Reviewer'); await page.fill('#email', 'review@example.com');
    await turnPage(page); await turnPage(page); await page.reload(); await page.evaluate(() => history.back()); await page.waitForURL((url) => !url.href.includes('start-a-project'), { timeout: 4000 }).catch(() => {});
    check(!page.url().includes('start-a-project'), `${label}: after a reload, Back leaves the form at once`, page.url());
    await context.close();
  }
  // A double click turns one page and chooses nothing on the next one.
  for (const [width, height] of [[390, 844], [768, 1024], [820, 1180], [1440, 900]]) {
    const context = await newContext({ viewport: { width, height }, reducedMotion: 'reduce' }), page = await context.newPage(), seen = [];
    await page.goto(new URL('start-a-project.html', SITE_URL).href, { waitUntil: 'load' });
    await page.locator('[name=projectType][value=Residential]').check(); await page.fill('#name', 'Reviewer'); await page.fill('#email', 'review@example.com');
    for (const n of [2, 3]) {
      await page.waitForTimeout(520); const at = await page.locator('#form-next').evaluate((b) => { b.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
      await page.mouse.click(...at); await page.waitForTimeout(150); await page.mouse.click(...at);
      seen.push(await page.evaluate((n) => document.querySelector('#form-page-title').innerText.startsWith(`Page ${n} of 3`) && document.querySelector('#review-panel').hidden && !document.querySelector('.check-list :checked') && document.activeElement.id === 'form-page-title', n));
    }
    check(seen.every(Boolean), `inquiry pages: a double click on Next at ${width}px turns one page`, seen); await context.close();
  }
  // High contrast still shows how far along the visitor is; and older browsers without randomUUID can use the form.
  {
    const context = await newContext({ viewport: { width: 390, height: 844 }, forcedColors: 'active', reducedMotion: 'reduce' }), page = await context.newPage(), bars = new Set();
    await page.addInitScript(() => { delete Crypto.prototype.randomUUID; });
    await page.goto(new URL('start-a-project.html', SITE_URL).href, { waitUntil: 'load' });
    check(await page.locator('#form-fields').isEnabled(), 'inquiry pages: the form works in a browser without randomUUID');
    for (const value of [1, 2, 3]) { await page.locator('#form-progress').evaluate((bar, v) => { bar.value = v; }, value); bars.add((await page.locator('#form-progress').screenshot()).toString('base64')); }
    check(bars.size === 3, 'inquiry pages: the bar fills up in forced colours too'); await context.close();
  }
}

// Spaces with a line to describe them, and photos that stay in the page.
async function inquiryPhotoChecks() {
  const context = await newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const page = await context.newPage(); const sent = [];
  page.on('request', (request) => { if (request.method() !== 'GET') sent.push(request.url()); });
  await page.goto(new URL('start-a-project.html', SITE_URL).href, { waitUntil: 'load' });
  const photo = await page.evaluate(async () => { const c = Object.assign(document.createElement('canvas'), { width: 3000, height: 1500 }); const g = c.getContext('2d'); for (let i = 0; i < 400; i++) { g.fillStyle = `hsl(${i * 7} 60% 60%)`; g.fillRect((i % 20) * 150, Math.floor(i / 20) * 75, 150, 75); } return c.toDataURL('image/png').split(',')[1]; });
  const file = (name, mimeType = 'image/png') => ({ name, mimeType, buffer: Buffer.from(photo, 'base64') });
  check(await page.locator('#rooms-commercial').isHidden() && await page.locator('#rooms-other').isHidden(), 'inquiry spaces: description lines start closed');
  await page.locator('[name=projectType][value=Commercial]').check(); await page.fill('#name', 'Preview Reviewer'); await page.fill('#email', 'review@example.com');
  await nextPage(page, 'Page 2 of 3: Your space');
  await page.locator('[name=rooms][value=Commercial]').check(); await page.fill('#rooms-commercial', 'A small bakery');
  await page.locator('[name=rooms][value=Other]').check(); await page.fill('#rooms-other', 'Mudroom'); await page.locator('[name=rooms][value=Other]').uncheck();
  await page.getByLabel('Patio/deck', { exact: true }).check();
  await nextPage(page, 'Page 3 of 3: The details');
  await page.setInputFiles('#photos', [file('one.png'), file('notes.txt', 'text/plain'), file('two.png')]);
  check(await page.locator('.photo-list li').count() === 2 && /2 photos added\. notes\.txt is not a photo\./.test(await page.locator('#photos-status').innerText()), 'inquiry photos: photos are listed and other files are refused');
  await page.waitForFunction(() => [...document.querySelectorAll('.photo-list img')].every((i) => i.naturalWidth > 0));
  await page.getByRole('button', { name: 'Remove photo one.png' }).press('Enter');
  check(await page.locator('.photo-list li').count() === 1 && await page.evaluate(() => document.activeElement.getAttribute('aria-label')) === 'Remove photo two.png', 'inquiry photos: one can be removed and focus stays in the list');
  const ring = await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return s.outlineColor === s.color && parseFloat(s.outlineOffset) < 0; });
  check(ring, 'inquiry photos: the focus ring is drawn light inside the dark remove button');
  const heic = path.join(await mkdtemp(path.join(tmpdir(), 'photo-')), 'IMG_1.HEIC'); await writeFile(heic, 'not decodable here');
  await page.setInputFiles('#photos', heic);
  check((await page.locator('.photo-list li').allInnerTexts()).join().includes('IMG_1.HEIC'), 'inquiry photos: an iPhone photo without a reported type is accepted');
  await page.setInputFiles('#photos', Array.from({ length: 12 }, (_, i) => file(`more-${i}.png`)));
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'inquiry photos: the page does not become wider than the screen');
  check(await page.locator('.photo-list li').count() === 10 && (await page.locator('#photos-status').innerText()).includes('Only the first 10'), 'inquiry photos: ten at most');
  await turnPage(page);
  const rows = await page.locator('#review-summary > div').evaluateAll((divs) => Object.fromEntries(divs.map((d) => [...d.children].map((c) => c.textContent))));
  check(rows.Spaces === 'Commercial (A small bakery), Patio/deck' && rows.Photos === '10 photos', 'inquiry spaces: the review lists the chosen spaces and photos', rows);
  await page.click('#confirm-inquiry');
  const note = await page.locator('#delivery-status').innerText();
  check(note.includes('Nothing was sent') && note.includes('attach your photos there') && !sent.length, 'inquiry photos: nothing leaves the page, and the visitor is told', { note, sent });
  await page.goto(SITE_URL, { waitUntil: 'load' }); await page.goBack({ waitUntil: 'load' }); await page.waitForTimeout(300);
  await page.evaluate(() => { document.querySelector('#form-next').click(); }); // Page 2, where the spaces are.
  const restored = await page.evaluate(() => { const box = document.querySelector('[name=rooms][value=Commercial]'), line = document.querySelector('#rooms-commercial'); return { ticked: box.checked, shown: line.getClientRects().length > 0, text: line.value }; });
  check(restored.ticked && restored.shown && restored.text === 'A small bakery', 'inquiry spaces: after Back, a ticked space still shows its description', restored);
  await context.close();
}

async function keyboardNavigation(context, label) {
  const page=await openPage(context);
  await page.keyboard.press('Tab');
  check(await page.getByRole('link',{name:'Skip to main content'}).evaluate(el=>el===document.activeElement),`${label}: skip link is first keyboard target`);
  await page.keyboard.press('Enter');
  // The page answers the skip link once more on hashchange; let that finish before moving the focus on.
  await page.evaluate(()=>new Promise((done)=>requestAnimationFrame(()=>setTimeout(done,100))));
  check(await page.evaluate(()=>document.activeElement.id==='main'),`${label}: skip link focuses main`);
  for(const name of ['Home','Philosophy','Gallery','About',/^(Working together|Process)$/,'Services',/^(Get in touch|Contact)/]) {
    await page.locator('.site-header').getByRole('link',{name}).focus();
    check(await page.evaluate(()=>{const r=document.activeElement.getBoundingClientRect();return !!document.activeElement.closest('.site-header')&&r.width>0&&r.left>=0&&r.right<=innerWidth}),`${label}: ${name} can be focused in the header`);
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
  check(await count() === '1 / 10', `${label}: viewer opens at 1 / 10`, await count());
  await shot(page, `viewer-${label}`);
  await page.click('#viewer-prev');
  check(await count() === '10 / 10', `${label}: Previous from 1 wraps to 12`, await count());
  await page.click('#viewer-next');
  check(await count() === '1 / 10', `${label}: Next from 12 wraps to 1`, await count());
  for (let n = 1; n <= 10; n++) {
    if (n > 1) await page.click('#viewer-next');
    await page.waitForFunction(() => { const i = document.querySelector('#viewer-image'); return i.complete && i.naturalWidth > 0; }, null, { timeout: 8000 }).catch(() => {});
    const state = await viewerState();
    const expectedScene = SCENES.scenes.find(s=>s.source===EXPECTED_GALLERY[n-1] && s.id==="study-1");
    check(await count() === `${n} / 10` && state.src === EXPECTED_GALLERY[n - 1] && state.loaded && state.alt.trim().length > 0, `${label}: viewer shows study ${n} / 10`, { count: await count(), ...state });
    check(Boolean(expectedScene) === state.hasOverlay, `${label}: viewer study ${n} has people only when showing the model`, { hasOverlay: state.hasOverlay, sceneId: state.sceneId });
    if (expectedScene) {
    check(state.aspect === 'xMidYMid meet' && state.ariaHidden === 'true' && state.active, `${label}: viewer study ${n} overlay uses xMidYMid meet, aria-hidden, and scene-active`, { aspect: state.aspect, ariaHidden: state.ariaHidden, active: state.active });
    check(state.actorCount === expectedScene.actors.length, `${label}: viewer study ${n} overlay has ${expectedScene.actors.length} actors`, { actors: state.actorCount });
    }
    check(state.allIdsPrefixed && state.allClipsPrefixed, `${label}: viewer study ${n} clip IDs rewritten with viewer- prefix without collision`, { allIds: state.allIdsPrefixed, allClips: state.allClipsPrefixed });
  }
  await page.click('#viewer-next');
  check(await count() === '1 / 10', `${label}: Next from 12 wraps to 1 (after full pass)`, await count());
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  const closedCheck = await page.evaluate(() => ({
    open: document.querySelector('#study-viewer').open,
    leftoverOverlays: document.querySelectorAll('.viewer-stage .scene-overlay').length,
    focusedOpener: document.activeElement === document.querySelector('[data-lightbox]'),
  }));
  check(!closedCheck.open && closedCheck.leftoverOverlays === 0 && closedCheck.focusedOpener, `${label}: Escape closes viewer, removes cloned overlay, and restores focus to opener`, closedCheck);

  if (exhaustiveKeyboard) {
    for (let n = 1; n <= 10; n++) {
      const link = page.locator('[data-lightbox]').nth(n - 1);
      await link.focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelector('#study-viewer').open, null, { timeout: 3000 }).catch(() => {});
      const openState = await viewerState();
      check(await count() === `${n} / 10` && openState.src === EXPECTED_GALLERY[n-1] && (EXPECTED_GALLERY[n-1].includes("architectural-model") ? openState.hasOverlay && openState.active : !openState.hasOverlay), `${label}: study ${n} opens from the keyboard with the correct image and people state`, { count: await count(), ...openState });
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
  const page = await openPage(context); await page.getByRole('link',{name:'Get in touch',exact:false}).last().click(); await page.waitForURL('**/start-a-project.html');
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
  await page.fill('#name', 'Preview Reviewer');
  await page.fill('#email', 'review@example.com');
  await page.fill('#location', 'Dallas'); await turnPage(page);
  await page.check('input[name=services][value="Virtual design"]'); await turnPage(page);
  await page.fill('#budget', 'About $40,000, flexible'); await page.selectOption('#timeline', 'Not sure yet');
  await page.fill('#details', '<img src=x onerror=alert(1)> ' + 'longword'.repeat(80));
  await turnPage(page);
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
  await turnPage(page);
  await page.evaluate(() => { window.__mail = []; addEventListener('click', (e) => { const a = e.target.closest?.('a[href^="mailto:"]'); if (a) { window.__mail.push(a.href); e.preventDefault(); } }, true); });
  await page.click('#confirm-inquiry');
  const mail = await page.evaluate(() => window.__mail), letter = new URL(mail[0]);
  check(mail.length === 1 && letter.pathname === 'heather@kingchingaya.com' && mail[0].length <= 1900 && ['Project type: Residential', 'Virtual design', 'Budget: About $40,000, flexible', 'Would like to begin: Not sure yet', 'Name: Preview Reviewer', 'Email: review@example.com', 'Project location: Dallas', 'longword'].every((part) => letter.searchParams.get('body').includes(part)), 'inquiry: an email to Heather opens with every answer', mail);
  const confirmation = await page.evaluate(() => ({ visible: !document.querySelector('#confirmation-panel').hidden, text: document.querySelector('#confirmation-panel').textContent }));
  check(!confirmation.visible && (await page.locator('#delivery-status').innerText()).includes('Nothing was sent'), 'inquiry: confirmation states nothing was sent');
  await shot(page, 'inquiry-confirmation-390');
  const bodyText = await page.evaluate(() => document.body.innerText);
  check(!SENT_CLAIM.test(bodyText), 'inquiry: page never claims a message was sent', bodyText.match(SENT_CLAIM)?.[0]);
  const storage = await page.evaluate(() => ({ writes: window.__storageWrites, length: localStorage.length + sessionStorage.length, cookie: document.cookie }));
  check(storage.writes === 0 && storage.length === 0 && storage.cookie === '', 'inquiry: no localStorage/sessionStorage/cookie writes', storage);
  check((await context.cookies()).length === 0, 'inquiry: no cookies set');
  const during = report.requests.slice(before);
  const bad = during.filter((r) => !(r.method === 'GET' && (r.url.startsWith(ORIGIN + '/') || r.url.startsWith('data:'))) || ['xhr', 'fetch', 'websocket', 'eventsource', 'ping', 'beacon'].includes(r.type));
  check(!bad.length, 'inquiry: no network requests other than same-origin static GETs', bad);
  await page.click('#edit-inquiry');
  check(await page.inputValue('#name')==='Preview Reviewer','inquiry: delivery failure preserves input');
  await page.goto(SITE_URL);
  await page.evaluate(() => document.querySelector('.process-list summary').focus());
  await page.keyboard.press('Enter');
  check(await page.evaluate(() => document.querySelector('.process-list details').open), 'keyboard: accordion opens with Enter');
  await page.close();
}

// The message must be readable where the visitor is looking, not merely present in the page.
async function inquiryVisibilityChecks(vp) {
  const label = `inquiry ${vp.width}x${vp.height}`;
  const context = await newContext({ viewport: vp });
  const page = await context.newPage();
  await page.goto(new URL('start-a-project.html', SITE_URL).href, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const settle = () => page.evaluate(async () => {
    let last = -1, same = 0;
    for (let i = 0; i < 60 && same < 4; i++) { await new Promise((r) => setTimeout(r, 50)); same = scrollY === last ? same + 1 : 0; last = scrollY; }
  });
  const submit = page.locator('#form-fields button[type=submit]');
  const visible = (selector) => page.evaluate((s) => {
    const el = document.querySelector(s), r = el.getBoundingClientRect(), top = document.querySelector('.site-header').getBoundingClientRect().bottom;
    return { text: el.textContent, top: r.top, bottom: r.bottom, headerBottom: top, height: innerHeight, ok: r.height > 0 && r.top >= top - 1 && r.bottom <= innerHeight + 1 };
  }, selector);
  const expectError = async (text, field, name) => {
    await submit.scrollIntoViewIfNeeded(); await settle(); await submit.click(); await settle();
    const error = await visible('#form-error');
    const link = await page.evaluate((s) => { const el = document.querySelector(s); return { described: el.getAttribute('aria-describedby') === 'form-error', focused: el === document.activeElement, together: el.closest('.field, fieldset').contains(document.querySelector('#form-error')) }; }, field);
    check(error.ok && error.text === text && link.described && link.focused && link.together, `${label}: ${name} message appears on screen beside its field`, { error, link });
  };
  await expectError('Choose a project type.', 'input[name=projectType]', 'project type');
  await page.getByText('Residential', { exact: true }).click();
  check(await page.locator('#form-error').isHidden() && await page.locator('[aria-invalid]').count() === 0, `${label}: choosing an answer clears the message`);
  await expectError('Enter your name.', '#name', 'name');
  await page.fill('#name', 'Preview Reviewer');
  await expectError('Enter a valid email address.', '#email', 'email');
  await page.fill('#email', 'review@example.com');
  for (let i = 0; i < 3; i++) { await page.waitForTimeout(520); await submit.click(); await settle(); }
  const title = await visible('#review-title');
  check(title.ok, `${label}: the review opens at its heading`, title);
  await context.close();
}

// Page weight: masters are several megabytes each and must never reach a visitor; animation frames wait until they are near.
async function pageWeightChecks() {
  const visit = async (options, scroll) => {
    const context = await newContext({ viewport: { width: 390, height: 844 }, ...options });
    const page = await context.newPage(); const files = new Map(); const pending = [];
    page.on('response', (response) => pending.push(response.body().then((body) => files.set(new URL(response.url()).pathname, body.length), () => {})));
    await page.goto(SITE_URL, { waitUntil: 'networkidle' }); await Promise.all(pending);
    const first = [...files.values()].reduce((a, b) => a + b, 0);
    // Requested before the page's own load event began, by the browser's clock.
    const early = await page.evaluate(() => { const { loadEventStart } = performance.getEntriesByType('navigation')[0]; return performance.getEntriesByType('resource').filter((e) => e.name.includes('/scenes/') && e.startTime < loadEventStart).map((e) => new URL(e.name).pathname); });
    if (scroll) {
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < height; y += 500) { await page.evaluate((top) => scrollTo({ top, behavior: 'instant' }), y); await page.waitForTimeout(60); }
      await page.waitForLoadState('networkidle'); await Promise.all(pending);
    }
    const result = { first, early, total: [...files.values()].reduce((a, b) => a + b, 0), scenes: [...files.keys()].filter((f) => f.includes('/scenes/')), masters: [...files.keys()].filter((f) => /\/assets\/(film|people|projects)\/|\.ttf$/.test(f)).filter((f) => !/radlush|archivo/.test(f)) };
    await context.close();
    return result;
  };
  const [normal, still] = await Promise.all([visit({}, true), visit({ reducedMotion: 'reduce' }, true)]);
  check(normal.first < 4_000_000 && normal.total < 5_000_000, 'page weight: the homepage opens below 4 MB and stays below 5 MB in full', { first: normal.first, total: normal.total });
  check(!normal.masters.length && !still.masters.length, 'page weight: no original master is downloaded', { normal: normal.masters, still: still.masters });
  const segments = SCENES.scenes[0].actors.length;
  check(new Set(normal.early).size === segments && normal.scenes.length > segments, 'page weight: only the rest poses load with the page; walking frames wait until it has finished', { early: normal.early, all: normal.scenes.length });
  check(still.scenes.length === segments, 'page weight: reduced motion never downloads the walking frames', still.scenes);
}

async function sceneVisibilityChecks() {
    const context = await newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
    const page = await openPage(context); await waitSiteReady(page);
    const study = page.locator('.kc-hero-art');
    const reserved = await study.locator(':scope > img').evaluate(img=>({height:img.getBoundingClientRect().height,width:img.getBoundingClientRect().width,w:Number(img.getAttribute('width')),h:Number(img.getAttribute('height')),loaded:img.complete}));
    check(reserved.height>0 && Math.abs(reserved.height-reserved.width*1092/1800)<1, 'hero loading: declared image dimensions reserve space before lazy decode',reserved);
    await study.scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>{
      const scene=document.querySelector('.kc-hero-art .scene-overlay'), animations=scene.getAnimations({subtree:true});
      return !scene.classList.contains('scene-paused') && animations.length===4 && animations.every(a=>a.playState==='running' && a.currentTime>0);
    },null,{timeout:850});
    const sample = () => page.evaluate(() => {
      const overlay = document.querySelector('.kc-hero-art .scene-overlay');
      return { paused: overlay.classList.contains('scene-paused'), active: overlay.classList.contains('scene-active'),
        animations: overlay.getAnimations({subtree:true}).filter(a=>a.animationName).map(a=>({name:a.animationName,time:a.currentTime,state:a.playState,delay:a.effect.getTiming().delay,duration:a.effect.getTiming().duration})) };
    });
    const visible=await sample();
    check(visible.active && !visible.paused && visible.animations.every(a=>a.state==='running'), 'scene visibility: visible house-model take starts and runs',visible);
    const frames=visible.animations.filter(a=>a.name==='scene-frames');
    check(frames.length===2 && frames[0].delay!==frames[1].delay && frames[0].duration!==frames[1].duration && frames.every(a=>a.delay+a.duration<=8801), 'scene pacing: house-model actors have distinct starts and durations with a finite shared budget',frames);
    // The top of the page: from the footer part of Services, which holds the model, can still be on screen.
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' })); await page.waitForTimeout(300);
    const hidden=await sample(); await page.waitForTimeout(250); const held=await sample();
    check(hidden.paused && !hidden.active && held.animations.length===0, 'scene visibility: out of sight the people go back to the start', {hidden,held});
    await study.scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>{const o=document.querySelector('.kc-hero-art .scene-overlay'),a=o.getAnimations({subtree:true});return !o.classList.contains('scene-paused')&&a.length===4&&a.every(x=>x.playState==='running'&&x.currentTime>0&&x.currentTime<1500)},null,{timeout:2000});
    check(true, 'scene visibility: returning starts the walk again');
    // The end of a take: they sit, fade, and walk again without any scrolling.
    await page.evaluate(()=>document.querySelector('.kc-hero-art .scene-overlay').getAnimations({subtree:true}).forEach(a=>a.finish()));
    await page.waitForFunction(()=>{const a=document.querySelector('.kc-hero-art .scene-overlay').getAnimations({subtree:true}).filter(x=>x.animationName);return a.length===4&&a.every(x=>x.playState==='running'&&x.currentTime>0)},null,{timeout:6000});
    check(true, 'scene loop: the walk begins again on its own');
    await page.locator('.study-noel [data-lightbox]').click();
    const covered=await sample();
    check(covered.animations.every(a=>a.state==='paused') && await page.locator('.viewer-scene').count()===0, 'scene visibility: Noel viewer has no people and background hero is paused',covered);
    await page.keyboard.press('Escape');
    await study.scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>document.querySelector('.kc-hero-art .scene-overlay').getAnimations({subtree:true}).every(a=>a.playState==='running'));
    check((await sample()).animations.every(a=>a.state==='running'), 'scene visibility: returning to hero resumes its take');
    await context.close();
}

// Seated people must never jump to the start of their walk in view, and one lost request must not make anyone vanish.
async function sceneArrivalChecks() {
  const visit = async (match, handle, steps) => {
    const context = await newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.route(match, handle);
    await page.goto(SITE_URL, { waitUntil: 'domcontentloaded' });
    const show = (selector) => page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center', behavior: 'instant' }), selector);
    const pose = () => page.evaluate(() => {
      const overlay = document.querySelector('.kc-hero-art .scene-overlay');
      return { active: overlay.classList.contains('scene-active'), loaded: overlay.classList.contains('scene-loaded'),
        resting: [...overlay.querySelectorAll('.actor-frames')].every((el) => Math.abs(new DOMMatrix(getComputedStyle(el).transform).m41 - parseFloat(getComputedStyle(el).getPropertyValue('--rest'))) < 1) };
    });
    await steps(page, show, pose);
    await context.close();
  };
  let release; const held = new Promise((resolve) => { release = resolve; });
  const late = visit(/walk-turn-0[1-7]\.webp/, async (route) => { await held; await route.continue(); }, async (page, show, pose) => {
    await show('.kc-hero-art'); await page.waitForTimeout(400);
    const before = await pose();
    const arrived = page.waitForResponse(/carla-walk-turn-07\.webp/); release(); await arrived; await page.waitForTimeout(900);
    const after = await pose();
    await page.waitForFunction(() => document.querySelector('.scene-overlay').getAnimations({ subtree: true }).filter((x) => x.animationName && x.playState === 'running').length === 4, null, { timeout: 3000 });
    check(before.resting && after.loaded, 'scene arrival: with frames that arrive late, seated people in view fade over to their walk', { before, after });
  });
  const failed = new Set(); let restRequests = 0;
  const lost = visit(/walk-turn-08\.webp/, (route) => { restRequests++; const url = route.request().url(); if (failed.has(url)) return route.continue(); failed.add(url); return route.abort(); }, async (page, show) => {
    await page.waitForFunction(() => document.querySelector('.scene-overlay.scene-loaded'), null, { timeout: 5000 }); await page.waitForTimeout(400);
    // Paint the final pose over the photograph and compare it with an empty scene.
    await show('.kc-hero-art');
    await page.waitForFunction(() => document.querySelector('.scene-overlay').getAnimations({ subtree: true }).length === 4);
    await page.evaluate(() => document.querySelector('.scene-overlay').getAnimations({ subtree: true }).forEach((a) => a.finish()));
    const people = page.locator('.kc-hero-art .scene-overlay .actor-frames');
    const painted = [];
    for (let i = 0; i < await people.count(); i++) {
      const clip = await people.nth(i).evaluate((el) => { const r = el.closest('svg.actor-sprite').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
      const seen = await page.screenshot({ clip });
      await people.nth(i).evaluate((el) => { el.lastElementChild.style.display = 'none'; }); const empty = await page.screenshot({ clip });
      painted.push(!seen.equals(empty));
    }
    check(failed.size === 2 && painted.length === 2 && painted.every(Boolean), 'scene arrival: a lost request for the seated pose is repeated and both people stay', { failed: failed.size, restRequests, painted });
  });
  await Promise.all([late, lost]);
}

// The heron arrives from the right each time, and the drawing itself is untouched afterwards. The opening plays again too.
async function flightChecks() {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const context = await newContext({ viewport }); const page = await openPage(context); await waitSiteReady(page);
    const show = (s) => page.evaluate((q) => document.querySelector(q).scrollIntoView({ block: 'start', behavior: 'instant' }), s);
    for (const round of [1, 2]) {
      await page.waitForFunction(() => document.querySelector('.kc-heron-clear')); await show('#process');
      const path = await page.evaluate(async () => { let under = true; const xs = []; const until = performance.now() + 11000;
        while (performance.now() < until) { const b = document.querySelector('.kc-heron'); if (!b) break; under = under && getComputedStyle(b.parentElement).zIndex === '-1' && getComputedStyle(document.querySelector('#process .kc-glass')).opacity === '1'; if (b.style.visibility === 'visible') { const r = b.getBoundingClientRect(); xs.push(r.left + r.width / 2); } await new Promise(requestAnimationFrame); }
        const m = document.querySelector('.kc-mural').getBoundingClientRect(); return { under, first: xs[0], last: xs.at(-1), rest: m.left + m.width * 1100 / 1541, back: Math.max(...xs.slice(1).map((x, i) => x - xs[i])), left: document.querySelectorAll('.kc-heron,.kc-heron-clear').length, wide: document.documentElement.scrollWidth <= innerWidth }; });
      check(path.under && path.first > viewport.width && Math.abs(path.last - path.rest) < 2 && path.back < 1.5 && path.left === 0 && path.wide, `heron ${viewport.width}, visit ${round}: flies in from the right, always behind the panel, and settles in its place`, path);
      await show('#top');
      await page.waitForFunction(() => document.querySelector('.kc-cafe-stage.is-whole canvas'), null, { timeout: 2000 });
      await page.waitForFunction(() => !document.querySelector('.kc-cafe-stage.is-whole, .kc-cutting'), null, { timeout: 14000 });
      check(true, `opening ${viewport.width}, visit ${round}: plays again on the way back up`);
    }
    await context.close();
  }
}

async function heroMotionChecks() {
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
      await Promise.all(animsHidden.map((a) => a.ready)); // a pause takes effect with the next frame, which a busy machine may delay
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

    check(done.active, 'hero motion: the seated people stay for a while after their walk', done.active);
    check(done.states.length >= 4 && done.states.every((s) => s.state === 'finished' && s.iterations === 1 && s.duration <= 8800),
      'hero motion: every scene animation finishes within 8.8s with iterations: 1', done.states);
    check(done.actorData.every((a) => a.actualMove && Math.abs(a.actualMove.x - a.expectedMove.x) < 1 && Math.abs(a.actualMove.y - a.expectedMove.y) < 1),
      'hero motion: actors rest at their final backyard positions (--tx, --ty)', done.actorData);
    check(done.actorData.every((a) => a.actualRestX !== null && Math.abs(a.actualRestX - a.expectedRestX) < 1),
      'hero motion: actors rest on their last frame (seated rest pose)', done.actorData);

    // Capture t4400 (final settled chat pose)
    await shot(page, 'hero-scene-t4400', page.locator('.hero-image-stage'));

    // Capture every selected study, excluding visual-only loop copies.
    for (const [i, studyImage] of (await page.locator('[data-lightbox]').all()).entries()) {
      await shot(page, `scene-study-${i + 1}`, studyImage);
    }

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
  } else if (process.env.PROBE_ONLY === 'hero-motion') {
    await section('motion: hero walk and chat sequence',heroMotionChecks);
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
    await page.getByRole('link',{name:'About',exact:true}).tap();
    await page.waitForFunction(()=>{const r=document.querySelector('#about').getBoundingClientRect(),h=document.querySelector('.site-header').getBoundingClientRect();return r.top>=h.bottom-1&&r.top<innerHeight/2},null,{timeout:4000});
    check(page.url().endsWith('#about'),'touch: one tap on the displayed menu goes to About, clear of the header');
    await page.locator('#site-footer').scrollIntoViewIfNeeded();
    await page.getByRole('link',{name:'Back to top',exact:true}).click();
    await page.waitForFunction(()=>scrollY===0,null,{timeout:6000}).catch(()=>{});
    check(await page.evaluate(()=>scrollY)===0&&!await page.locator('#main').getAttribute('hidden'),'the footer logo goes back to the top');
    for(const [from,tall] of [['','bottom of the home page'],['start-a-project.html','inquiry page']]) {
      await page.goto(`${SITE_URL}${from}`,{waitUntil:'load'}); await page.evaluate(()=>scrollTo({top:document.body.scrollHeight,behavior:'instant'}));
      await page.getByRole('link',{name:'Home',exact:true}).tap();
      await page.waitForFunction(()=>scrollY===0&&location.hash==='#top'&&document.querySelector('.kc-photo-hero'),null,{timeout:6000}).catch(()=>{});
      check(await page.evaluate(()=>scrollY===0&&!!document.querySelector('.kc-photo-hero')),`touch: Home goes to the top of the home page from the ${tall}`,await page.evaluate(()=>[location.href,scrollY]));
    }
    await context.close();
  });

  await section('scene arrival', sceneArrivalChecks);
  await section('heron and opening', flightChecks);

  await section('motion: hero walk and chat sequence', heroMotionChecks);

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
      check(await page.locator('[data-lightbox][href]').count() === 10, `${label}: twelve gallery links remain plain links`);
      const inquiry = await context.newPage(); await inquiry.goto(new URL('start-a-project.html',SITE_URL).href);
      check(await inquiry.locator('#form-fields').getAttribute('disabled') !== null && await inquiry.locator('#form-fields button[type=submit]').isDisabled(),`${label}: no-JS inquiry cannot submit`);
      check(await inquiry.locator('#inquiry-form .preview-note').isVisible(),`${label}: no-JS email fallback`); await inquiry.close();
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

  for (const vp of [...VIEWPORTS, { width: 880, height: 900 }, { width: 1050, height: 800 }, { width: 1600, height: 900 }, { width: 844, height: 390 }]) await section(`glass contrast ${vp.width}`, () => glassContrastChecks(vp));

  await section('small screens', smallScreenChecks);
  await section('small screens: gallery touch', galleryTouchChecks);
  await section('small screens: inquiry photos', inquiryPhotoChecks);
  await section('small screens: inquiry pages', inquiryPagesChecks);

  await section('page weight', pageWeightChecks);

  for (const vp of VIEWPORTS) await section(`inquiry visibility ${vp.width}`, () => inquiryVisibilityChecks(vp));

  await section('inquiry', async () => {
    const context = await newContext({ viewport: { width: 390, height: 844 } });
    await inquiryChecks(context);
    await context.close();
  });

  }

  const nonLocal = report.requests.filter((r) => !(r.method === 'GET' && (r.url.startsWith(ORIGIN + '/') || r.url.startsWith('data:') || r.url.startsWith(`blob:${ORIGIN}/`) || r.url.startsWith('mailto:heather@kingchingaya.com')))); // blob: is a chosen photo shown from the visitor's own device; mailto: opens the visitor's own email app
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

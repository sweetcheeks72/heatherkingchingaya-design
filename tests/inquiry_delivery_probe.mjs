// The built page in a real browser, sending through the real handlers, Nodemailer and @vercel/blob to local stand-ins.
// No email leaves this machine, so a pass is NOT proof that a real inbox received anything.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { inquiryHandler, limiter, photoHandler } from '../server/inquiry.mjs';
import { connectStore, mailer } from '../server/services.mjs';
import { fakeMailbox, fakeStorage, readLetter, serveSite } from './inquiry_rig.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');

const folder = await mkdtemp(path.join(tmpdir(), 'site-'));
execFileSync(process.execPath, [path.join(import.meta.dirname, '../scripts/build_site.mjs'), folder], { env: { ...process.env, GMAIL_USER: 'x', GMAIL_APP_PASSWORD: 'x', BLOB_STORE_ID: 'x' } });
const browser = await chromium.launch({ chromiumSandbox: true, ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}) });
const deadline = setTimeout(() => browser.close(), 55000);
const wide = () => limiter(1000, 10);
let checks = 0;
const ok = (value, note) => { assert.ok(value, note); checks++; };
const storage = fakeStorage(), boxes = [], sites = [];

async function open() {
  const box = await fakeMailbox(), store = connectStore();
  const site = await serveSite(folder, { '/api/photo': photoHandler({ store, limit: wide() }), '/api/inquiry': inquiryHandler({ store, mail: mailer(box.options, 'site@example.com'), limit: wide() }) });
  boxes.push(box); sites.push(site);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }), page = await context.newPage();
  const strangers = []; page.on('request', (request) => { if (!/^(blob:|data:)/.test(request.url()) && !request.url().startsWith(site.url)) strangers.push(request.url()); });
  await page.goto(`${site.url}start-a-project.html`);
  await page.getByLabel('Residential', { exact: true }).check();
  await page.getByLabel('Name (required)', { exact: true }).fill('Mechanism Test');
  await page.getByLabel('Email (required)', { exact: true }).fill('test@example.org');
  return { box, context, page, strangers };
}
const review = (page) => page.getByRole('button', { name: 'Review inquiry' }).click();
const send = (page) => page.getByRole('button', { name: 'Send inquiry' }).click();
const outcome = async (page, words) => { await page.waitForFunction(() => /was not sent|could not confirm|offline/.test(document.querySelector('#delivery-status').textContent)); const text = await page.locator('#delivery-status').innerText(); ok(words.test(text), text); ok(!(await page.locator('#confirmation-panel').isVisible()), 'no confirmation'); };
const noise = (page, width, height) => page.evaluate(([w, h]) => { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d'), d = g.createImageData(w, h); for (let i = 0; i < d.data.length; i++) d.data[i] = i % 4 === 3 ? 255 : Math.random() * 256; g.putImageData(d, 0, 0); return c.toDataURL('image/png').split(',')[1]; }, [width, height]);

try {
  await Promise.all([
    // Everything arrives, once, with photos made smaller; then the page is ready for another inquiry.
    (async () => {
      const { box, context, page, strangers } = await open();
      ok((await page.locator('.preview-note p').first().innerText()).includes('straight to my inbox') || (await page.locator('.preview-note').innerText()).includes('straight to my inbox'), 'the page explains direct sending');
      await page.getByLabel('Phone (optional)', { exact: true }).fill('555-0100');
      await page.getByLabel('Living room', { exact: true }).check(); await page.getByLabel('Decor + Styling', { exact: true }).check();
      await page.locator('[name=rooms][value=Other]').check(); await page.getByLabel('Describe the space', { exact: true }).fill('Mudroom');
      await page.selectOption('#budget', '$15,000 to $50,000'); await page.selectOption('#timeline', 'Within 3 months');
      await page.fill('#details', 'Line one\nLine two');
      const wideOne = Buffer.from(await noise(page, 2400, 1200), 'base64'), tall = Buffer.from(await noise(page, 450, 4500), 'base64');
      await page.setInputFiles('#photos', [{ name: 'room.png', mimeType: 'image/png', buffer: wideOne }, { name: 'long.png', mimeType: 'image/png', buffer: tall }]);
      await review(page);
      ok(!(await page.locator('#review-panel').innerText()).includes('Leave this empty'), 'the trap is not shown');
      await page.locator('#confirm-inquiry').dblclick();
      await page.locator('#confirmation-panel').waitFor({ state: 'visible' });
      ok(box.letters.length === 1, 'one email, even after a double click');
      const letter = await readLetter(box.letters[0].raw);
      for (const part of ['Phone: 555-0100', 'Spaces: Living room, Other (Mudroom)', 'Support: Decor + Styling', 'Budget: $15,000 to $50,000', 'Would like to begin: Within 3 months', 'Line one\nLine two']) ok(letter.text.includes(part), `${part} missing in ${letter.text}`);
      ok(letter.to === 'heather@kingchingaya.com' && letter.replyTo.includes('test@example.org'), 'to Heather, reply to the visitor');
      ok(JSON.stringify(letter.files.map(({ name, type }) => [name, type])) === JSON.stringify([['01 room.jpg', 'image/jpeg'], ['02 long.jpg', 'image/jpeg']]), JSON.stringify(letter.files));
      ok(letter.files.every(({ size }) => size <= 1_700_000), 'photos fit ten to an email');
      ok(!strangers.length, `the page contacted ${strangers}`);
      await page.getByRole('button', { name: 'Start over' }).click();
      ok(await page.getByLabel('Name (required)', { exact: true }).inputValue() === '' && await page.locator('.photo-list li').count() === 0, 'cleared');
      await page.getByLabel('Residential', { exact: true }).check(); await page.fill('#name', 'Second'); await page.fill('#email', 'second@example.org'); await review(page);
      ok(!(await page.locator('#delivery-status').isVisible()), 'a second inquiry does not start with an old message');
      await context.close();
    })(),
    // Ten photos.
    (async () => {
      const { box, context, page } = await open(), one = Buffer.from(await noise(page, 700, 700), 'base64');
      await page.setInputFiles('#photos', Array.from({ length: 10 }, (_, i) => ({ name: `p${i}.png`, mimeType: 'image/png', buffer: one })));
      await review(page);
      // The keyboard keeps its place and nothing holds back the progress messages.
      await page.route('**/api/photo', async (route) => { await new Promise((next) => setTimeout(next, 100)); await route.continue(); });
      await page.locator('#confirm-inquiry').focus(); await page.keyboard.press('Enter');
      await page.waitForFunction(() => /photo 2 of 10/.test(document.querySelector('#delivery-status').textContent));
      ok(await page.evaluate(() => document.activeElement.id === 'confirm-inquiry' && !document.querySelector('[aria-busy]')), 'focus stays and progress is announced');
      await page.keyboard.press('Enter'); await page.locator('#edit-inquiry').click({ force: true }); ok(await page.locator('#review-panel').isVisible(), 'editing waits until sending ends');
      await page.locator('#confirmation-panel').waitFor({ state: 'visible' }); ok(box.letters.length === 1, 'one email');
      ok((await readLetter(box.letters[0].raw)).files.length === 10, 'ten attached'); await context.close();
    })(),
    // The mailbox refuses, then works: honest message, nothing lost, one email in the end.
    (async () => {
      const { box, context, page } = await open(); box.mode = 'badlogin';
      await review(page); await send(page); await outcome(page, /was not sent.*heather@kingchingaya\.com/);
      box.mode = 'hangup'; await send(page); await page.waitForFunction(() => /could not confirm/.test(document.querySelector('#delivery-status').textContent)); await outcome(page, /could not confirm/);
      box.mode = 'ok'; await page.getByRole('button', { name: 'Edit details' }).click(); ok(await page.getByLabel('Name (required)', { exact: true }).inputValue() === 'Mechanism Test', 'answers kept');
      await review(page); await send(page); await page.locator('#confirmation-panel').waitFor({ state: 'visible' }); ok(box.letters.length === 1, 'sent once'); await context.close();
    })(),
    (async () => {
      const { box, context, page } = await open(); await review(page); await context.setOffline(true); await send(page);
      await outcome(page, /offline\. Nothing was sent/); ok(!box.letters.length, 'nothing sent offline'); await context.close();
    })(),
    // Photos that cannot go are named, and the inquiry is not sent without them unnoticed.
    (async () => {
      const { box, context, page } = await open();
      await page.setInputFiles('#photos', { name: 'IMG_9.HEIC', mimeType: 'image/heic', buffer: Buffer.alloc(4_100_000, 7) });
      await review(page); await send(page); await outcome(page, /was not sent.*“IMG_9\.HEIC” is too large to send/);
      await page.getByRole('button', { name: 'Edit details' }).click(); await page.getByRole('button', { name: 'Remove photo IMG_9.HEIC' }).click();
      await page.setViewportSize({ width: 320, height: 700 }); const long = '472345678_1234567890123456_1234567890123456789_n', fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
      await page.setInputFiles('#photos', [{ name: `${long}.mp4`, mimeType: 'video/mp4', buffer: Buffer.from('x') }, { name: `${long}.heic`, mimeType: 'image/heic', buffer: Buffer.alloc(4_100_000, 7) }]);
      ok(await fits(), 'a long file name fits a small phone'); await review(page); await send(page); await page.waitForFunction((name) => document.querySelector('#delivery-status').textContent.includes(name), long); ok(await fits(), 'and so does the message about it');
      await page.getByRole('button', { name: 'Edit details' }).click(); await page.getByRole('button', { name: `Remove photo ${long}.heic` }).click();
      await page.setInputFiles('#photos', { name: 'drawing.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
      await review(page); await send(page); await page.waitForFunction(() => /drawing/.test(document.querySelector('#delivery-status').textContent)); await outcome(page, /“drawing\.svg” is not a photo I can receive/);
      ok(!box.letters.length, 'nothing sent'); await context.close();
    })(),
  ]);
  ok(storage.saves.length === 12 && storage.files.size === 0, `no stored copies remain (${storage.saves.length} saved, ${storage.files.size} left)`);
  console.log(`PASS: ${checks} inquiry sending checks with local stand-ins; delivery to a real inbox remains UNVERIFIED`);
} finally { clearTimeout(deadline); await browser.close(); storage.close(); boxes.forEach((box) => box.close()); sites.forEach((site) => site.close()); await rm(folder, { recursive: true, force: true }); }

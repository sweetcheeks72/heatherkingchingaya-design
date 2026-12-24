// Runs the real handlers, Nodemailer and @vercel/blob against stand-ins (inquiry_rig.mjs). No email leaves this machine:
// passing here is not proof that Gmail accepts the mailbox's password or that Heather received anything.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { inquiryHandler, limiter, photoHandler, photoType, progressHandler, unfinishedHandler, PHOTO_BYTES, RECIPIENT } from '../server/inquiry.mjs';
import { connectMail, connectStore, gmail, mailer, onReminder } from '../server/services.mjs';
import { fakeMailbox, fakeStorage, readLetter } from './inquiry_rig.mjs';

let box, storage, upload, send, progress, wake, notes, logged;
const realError = console.error;
const wide = () => limiter(1000, 10);
before(async () => { box = await fakeMailbox(); });
beforeEach(() => {
  storage?.close(); storage = fakeStorage(); box.letters.length = 0; box.mode = 'ok'; logged = [];
  console.error = (...parts) => logged.push(parts.join(' '));
  const store = connectStore(), mail = mailer(box.options, 'site@example.com');
  upload = photoHandler({ store, limit: wide() }); send = inquiryHandler({ store, mail, limit: wide() }); notes = [];
  progress = progressHandler({ store, remind: async (note) => { notes.push(note); }, limit: wide() }); wake = unfinishedHandler({ store, mail });
});
after(() => { console.error = realError; storage.close(); box.close(); });

const post = (body, headers = {}) => new Request('https://kc.example/api/x', { method: 'POST', body, headers: { origin: 'https://kc.example', host: 'kc.example', ...headers } });
const jpeg = (size = 500, seed = 1) => { const bytes = Buffer.alloc(size, seed); bytes.set([0xff, 0xd8, 0xff, 0xe0]); return bytes; };
const full = {
  projectType: 'Residential', services: 'Room Refresh, Decor + Styling', rooms: 'Living room, Other (Mudroom)', budget: 'Somewhere between $15,000 and $50,000, depending on the scope and what we find behind the walls',
  timeline: 'Within 3 months', name: 'Zoë Müller-Øst 林', email: 'client@example.org', phone: '555-0100', location: 'Dallas', details: 'First line\r\nSecond “line” 🌿\n.\nAfter a lone dot',
};
const ask = async (input, headers) => { const answer = await send(post(JSON.stringify(input), headers)); return [answer.status, await answer.json()]; };
const add = async (bytes, headers) => { const answer = await upload(post(bytes, headers)); return [answer.status, await answer.json()]; };

test('ten photos and every answer arrive whole in one email, and the stored copies are removed', async () => {
  const originals = Array.from({ length: 10 }, (_, i) => jpeg(900_000 + i, i + 1)), photos = [];
  for (const [i, bytes] of originals.entries()) {
    const [status, result] = await add(bytes); assert.equal(status, 200);
    photos.push({ photo: result.photo, name: i ? `IMG ${i}.HEIC` : '../../wohn"zimmer\r\nBcc: x@example.net.jpg' });
  }
  assert.ok(storage.saves.every(({ headers }) => headers['x-vercel-blob-access'] === 'private' && headers['x-content-type'] === 'image/jpeg'), JSON.stringify(storage.saves[0]));
  assert.ok(storage.saves.every(({ headers }) => Object.entries(headers).some(([key, value]) => /ttl/i.test(key) && value === '1')), 'the storage removes forgotten copies itself');
  assert.deepEqual(await ask({ ...full, photos }), [200, { ok: true }]);
  assert.equal(box.letters.length, 1); assert.deepEqual(box.letters[0].to, [RECIPIENT]);
  assert.deepEqual(box.login, ['site@example.com', 'rig-password']);
  const letter = await readLetter(box.letters[0].raw);
  assert.equal(letter.to, RECIPIENT); assert.ok(letter.from.includes('site@example.com')); assert.ok(!letter.names.includes('bcc') && !letter.names.includes('cc'));
  assert.ok(letter.replyTo.includes('client@example.org') && letter.replyTo.includes('Zoë Müller-Øst 林'), letter.replyTo);
  assert.equal(letter.subject, 'Project inquiry from Zoë Müller-Øst 林');
  for (const part of ['Project type: Residential', 'Support: Room Refresh, Decor + Styling', 'Spaces: Living room, Other (Mudroom)', 'Budget: Somewhere between $15,000 and $50,000, depending on the scope and what we find behind the walls', 'Would like to begin: Within 3 months', 'Name: Zoë Müller-Øst 林', 'Email: client@example.org', 'Phone: 555-0100', 'Project location: Dallas', 'First line\nSecond “line” 🌿\n.\nAfter a lone dot', 'Photos: 10 attached']) assert.ok(letter.text.includes(part), part);
  assert.deepEqual(letter.files.map(({ sha }) => sha), originals.map((bytes) => createHash('sha256').update(bytes).digest('hex')), 'every photo is unchanged and in order');
  assert.ok(letter.files.every(({ type, name }, i) => type === 'image/jpeg' && name.startsWith(String(i + 1).padStart(2, '0')) && name.endsWith('.jpg') && !/[\\/"\r\n:]/.test(name)), JSON.stringify(letter.files.map(({ name }) => name)));
  assert.equal(storage.files.size, 0); assert.equal(storage.removed.length, 10); assert.deepEqual(logged, []);
});

test('a short inquiry without photos is sent, and empty answers say so', async () => {
  assert.deepEqual(await ask({ projectType: 'Commercial', name: 'A', email: 'a@b.co' }), [200, { ok: true }]);
  const letter = await readLetter(box.letters[0].raw);
  assert.ok(letter.text.includes('Budget: Not specified') && letter.text.includes('Photos: None')); assert.equal(letter.files.length, 0);
});

test('nothing a visitor types can add a header or another recipient', async () => {
  assert.equal((await ask({ ...full, name: 'Eve\r\nBcc: other@example.net', phone: '1\nTo: other@example.net' }))[0], 200);
  for (const email of ['a@b.co>,<other@example.net', 'a@b.co,other@example.net', '"x y"@example.net', 'a..b@example.net', 'örtlich@example.net', 'a@b']) await ask({ ...full, email });
  assert.equal(box.letters.length, 4, 'one impossible address is refused; an unusual one does not lose the inquiry');
  for (const { to, raw } of box.letters) {
    assert.deepEqual(to, [RECIPIENT]);
    const letter = await readLetter(raw); assert.equal(letter.to, RECIPIENT);
    assert.ok(!letter.names.includes('bcc') && !letter.names.includes('cc') && letter.names.filter((name) => name === 'to').length === 1);
    assert.ok(!letter.replyTo || letter.replyTo.endsWith(' <client@example.org>'), letter.replyTo);
  }
});

test('incomplete, oversized or automatic inquiries are refused and nothing is sent', async () => {
  const photo = { photo: 'inquiries/00000000-0000-0000-0000-000000000000.jpg', name: 'x' };
  for (const change of [{ projectType: 'Other' }, { projectType: undefined }, { name: ' \n ' }, { email: 'nobody' }, { email: 'a@b.co\r\nBcc: c@d.co' }, { details: 'x'.repeat(10_001) }, { name: ['a'] }, { leaveEmpty: 'http://spam.example' },
    { photos: 'x' }, { photos: [{ photo: '../secret.jpg', name: 'x' }] }, { photos: [{ photo: 'https://example.net/a.jpg', name: 'x' }] }, { photos: [photo, photo] }, { photos: Array(11).fill(photo) }, { photos: [{ photo: photo.photo }] }]) {
    const [status, result] = await ask({ ...full, ...change }); assert.equal(status, 400, JSON.stringify(change).slice(0, 90)); assert.equal(result.ok, false); assert.equal(result.sent, false);
  }
  assert.equal((await send(post('not json'))).status, 400); assert.equal((await send(post('null'))).status, 400);
  assert.equal((await send(post('x'.repeat(100_001)))).status, 413);
  assert.equal(box.letters.length, 0);
});

test('only photos are stored, whatever they are called', async () => {
  for (const bytes of [Buffer.from('<svg onload="x"></svg>'), Buffer.from('MZ program'), Buffer.alloc(0), Buffer.from('%PDF-1.7')]) assert.equal((await add(bytes, { 'content-type': 'image/jpeg' }))[0], 415);
  assert.equal((await add(jpeg(PHOTO_BYTES + 1)))[0], 413); assert.equal(storage.files.size, 0);
  assert.equal((await add(jpeg(PHOTO_BYTES)))[0], 200);
  const box4 = (brand) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftyp${brand}0000`)]);
  assert.deepEqual([box4('heic'), box4('mif1'), box4('avif'), box4('isom'), Buffer.from('RIFF0000WEBP'), Buffer.from('GIF89a')].map((bytes) => photoType(bytes)?.[0]), ['heic', 'heic', 'avif', undefined, 'webp', 'gif']);
});

test('photos that together exceed one email are refused and removed', async () => {
  const photos = []; for (let i = 0; i < 5; i++) photos.push({ photo: (await add(jpeg(3_900_000, i)))[1].photo, name: 'x.jpg' });
  assert.deepEqual(await ask({ ...full, photos }), [413, { ok: false, sent: false, reason: 'photos too large' }]);
  assert.equal(box.letters.length, 0); assert.equal(storage.files.size, 0);
});

test('requests from other websites are refused', async () => {
  for (const origin of ['https://other.example', 'null', '']) {
    assert.equal((await ask(full, { origin }))[0], 403); assert.equal((await add(jpeg(), { origin }))[0], 403);
  }
  assert.equal(box.letters.length + storage.files.size, 0);
});

test('a missing photo stops the inquiry instead of sending it without the photo', async () => {
  const [status, result] = await ask({ ...full, photos: [{ photo: 'inquiries/00000000-0000-0000-0000-000000000000.jpg', name: 'x' }] });
  assert.equal(status, 409); assert.equal(result.sent, false); assert.equal(box.letters.length, 0);
});

test('mail problems are never reported as sent, and private details stay out of the log', async () => {
  for (const [mode, sent] of [['badlogin', false], ['refuse', false], ['hangup', null]]) {
    box.mode = mode; const { photo } = (await add(jpeg()))[1];
    const [status, result] = await ask({ ...full, photos: [{ photo, name: 'mine.jpg' }] });
    assert.equal(status, 502, mode); assert.deepEqual(result, { ok: false, sent, reason: 'failed' }, mode); assert.equal(storage.files.size, 0);
  }
  const nobody = inquiryHandler({ store: connectStore(), mail: mailer({ ...box.options, port: 1 }, 'site@example.com'), limit: wide() });
  assert.equal((await (await nobody(post(JSON.stringify(full)))).json()).sent, false, 'an unreachable mail server');
  storage.down = true; assert.equal((await add(jpeg()))[0], 502);
  assert.equal(logged.length, 5); assert.ok(!/Zoë|client@|555|mine|rig-password|Mudroom/.test(logged.join('\n')), logged.join('\n'));
});

test('until the mailbox is connected the service says it is not', async () => {
  assert.equal(connectMail(), null);
  assert.equal((await inquiryHandler({ store: connectStore(), mail: null })(post(JSON.stringify(full)))).status, 503);
  assert.equal((await photoHandler({ store: null })(post(jpeg()))).status, 503);
  const real = gmail('a@example.com', 'secret'); assert.deepEqual([real.host, real.port, real.secure, real.auth.user], ['smtp.gmail.com', 465, true, 'a@example.com']);
});

test('one visitor cannot flood the service, and is welcome again later', () => {
  const check = limiter(3, 10), from = (ip) => new Request('https://kc.example', { headers: { 'x-real-ip': ip } });
  for (let i = 0; i < 3; i++) check(from('1.1.1.1'), i);
  assert.throws(() => check(from('1.1.1.1'), 4), { status: 429 }); check(from('2.2.2.2'), 4); check(from('1.1.1.1'), 700_000);
});

test('both services apply the limit', async () => {
  const store = connectStore(), mail = mailer(box.options, 'site@example.com');
  const once = inquiryHandler({ store, mail, limit: limiter(1, 10) }), single = photoHandler({ store, limit: limiter(1, 10) });
  assert.equal((await once(post(JSON.stringify(full)))).status, 200); assert.equal((await once(post(JSON.stringify(full)))).status, 429);
  assert.equal((await single(post(jpeg()))).status, 200); assert.equal((await single(post(jpeg()))).status, 429);
  assert.equal(box.letters.length, 1);
});

test('a sent inquiry is confirmed promptly even when the storage cannot delete', async () => {
  const { photo } = (await add(jpeg()))[1], start = Date.now(); storage.stuck = true;
  assert.deepEqual(await ask({ ...full, photos: [{ photo, name: 'x.jpg' }] }), [200, { ok: true }]);
  assert.ok(Date.now() - start < 5000, `${Date.now() - start} ms`); assert.equal(box.letters.length, 1); assert.equal(logged.length, 1);
});

test('the storage also works with the identity Vercel gives a project instead of a fixed key', async () => {
  const part = (data) => Buffer.from(JSON.stringify(data)).toString('base64url'), soon = Math.floor(Date.now() / 1000) + 3600;
  delete process.env.BLOB_READ_WRITE_TOKEN; process.env.BLOB_STORE_ID = 'store_rigstore';
  storage.key = process.env.VERCEL_OIDC_TOKEN = `${part({ alg: 'none' })}.${part({ exp: soon })}.x`;
  try {
    const store = connectStore(); await store.save('inquiries/a.jpg', jpeg(), 'image/jpeg');
    assert.ok((await store.read('inquiries/a.jpg', AbortSignal.timeout(5000))).equals(jpeg())); await store.remove(['inquiries/a.jpg']); assert.equal(storage.files.size, 0);
  } finally { delete process.env.BLOB_STORE_ID; delete process.env.VERCEL_OIDC_TOKEN; }
});

test('the files Vercel runs are wired to Gmail and the storage', async () => {
  Object.assign(process.env, { GMAIL_USER: 'a@example.com', GMAIL_APP_PASSWORD: 'abcd efgh ijkl mnop' });
  try {
    const { from, transport: { options } } = connectMail();
    assert.deepEqual([from, options.host, options.port, options.secure, options.auth.user, options.auth.pass], ['a@example.com', 'smtp.gmail.com', 465, true, 'a@example.com', 'abcdefghijklmnop']);
    const [photo, inquiry] = await Promise.all([import('../api/photo.mjs'), import('../api/inquiry.mjs')]);
    assert.deepEqual([Object.keys(photo), Object.keys(inquiry)], [['POST'], ['POST']]);
    assert.equal((await photo.POST(post(jpeg()))).status, 200, 'connected to the storage');
    // Stops before any email: the answer proves mailbox and storage are both connected (otherwise 503).
    assert.equal((await inquiry.POST(post(JSON.stringify({ ...full, photos: [{ photo: 'inquiries/00000000-0000-0000-0000-000000000000.jpg', name: 'x' }] })))).status, 409);
  } finally { delete process.env.GMAIL_USER; delete process.env.GMAIL_APP_PASSWORD; }
  // Vercel cannot rename a saved secret, so names typed in small letters work too.
  Object.assign(process.env, { gmail_user: 'b@example.com', gmail_app_password: 'abcd efgh' });
  try { const { auth } = connectMail().transport.options; assert.deepEqual([auth.user, auth.pass], ['b@example.com', 'abcdefgh']); }
  finally { delete process.env.gmail_user; delete process.env.gmail_app_password; }
  const ignored = (await readFile(new URL('../.vercelignore', import.meta.url), 'utf8')).trim().split('\n');
  assert.deepEqual(ignored, ['docs', 'handoff', 'research-people', 'tests', 'verification'], 'nothing the build or the service needs is left behind');
});

test('the build switches direct sending on only when every part is connected', async () => {
  const all = { GMAIL_USER: 'x', GMAIL_APP_PASSWORD: 'x', BLOB_STORE_ID: 'x' }, without = (key) => ({ ...all, [key]: ' ' });
  for (const [settings, on] of [[{}, false], [without('GMAIL_USER'), false], [without('GMAIL_APP_PASSWORD'), false], [without('BLOB_STORE_ID'), false], [all, true], [{ ...without('BLOB_STORE_ID'), BLOB_READ_WRITE_TOKEN: 'x' }, true], [{ gmail_user: 'x', gmail_app_password: 'x', BLOB_READ_WRITE_TOKEN: 'x' }, true]]) {
    const folder = await mkdtemp(path.join(tmpdir(), 'build-'));
    execFileSync(process.execPath, [new URL('../scripts/build_site.mjs', import.meta.url).pathname, folder], { env: { PATH: process.env.PATH, ...settings } });
    const page = await readFile(path.join(folder, 'start-a-project.html'), 'utf8'); await rm(folder, { recursive: true });
    assert.equal(page.includes('data-inquiry-endpoint="/api/inquiry"'), on, JSON.stringify(settings)); assert.equal(page.includes('data-inquiry-endpoint=""'), !on);
  }
});

const draft = '0f8fad5b-d9cb-469f-a165-70867728950e';
const keep = async (input, headers) => { const answer = await progress(post(JSON.stringify(input), headers)); return [answer.status, await answer.json()]; };
const start = { projectType: 'Residential', name: 'Zoë', email: 'client@example.org', phone: '555-0100', draft };

test('someone who stops after page 1 or page 2 is reported once, with everything up to there', async () => {
  assert.deepEqual(await keep({ ...start, page: 1 }), [200, { ok: true }]);
  assert.deepEqual(await keep({ ...start, services: 'Renovations', page: 2 }), [200, { ok: true }]);
  assert.ok(!/Zoë|client@|555|Renovations/.test(JSON.stringify(notes)), 'the timer is given no answers');
  assert.ok(storage.saves.every(({ headers }) => headers['x-vercel-blob-access'] === 'private' && Object.entries(headers).some(([key, value]) => /ttl/i.test(key) && value === '1')), 'kept privately, for a day at most');
  assert.ok(storage.saves.some(({ headers }) => headers['x-allow-overwrite'] === '1'), JSON.stringify(storage.saves[1].headers));
  assert.deepEqual([await wake(notes[0]), await wake(notes[1]), await wake(notes[1])], ['newer page', 'sent', 'finished'], 'one email, even when the timer repeats itself');
  assert.equal(box.letters.length, 1); assert.deepEqual(box.letters[0].to, [RECIPIENT]); assert.equal(storage.files.size, 0);
  const letter = await readLetter(box.letters[0].raw);
  assert.equal(letter.subject, 'Unfinished inquiry from Zoë (page 2 of 3)'); assert.ok(letter.replyTo.includes('client@example.org'));
  for (const part of ['page 1 to 2 of 3 and has not finished', 'Support: Renovations', 'Spaces: Not specified', 'Budget: Not completed', 'Phone: 555-0100']) assert.ok(letter.text.includes(part), letter.text);
});

test('a finished inquiry is never also reported as unfinished', async () => {
  for (const page of [1, 2, 3]) await keep({ ...full, draft, page });
  assert.equal((await ask({ ...full, draft }))[0], 200);
  const left = [...storage.files]; assert.ok(left.length === 1 && /^sent\/[0-9a-f]{64}\.json$/.test(left[0][0]) && /^\{"when":\d+\}$/.test(left[0][1].bytes), 'only the time of sending is remembered');
  for (const note of notes) assert.equal(await wake(note), 'finished');
  assert.equal(box.letters.length, 1); assert.equal((await readLetter(box.letters[0].raw)).subject, 'Project inquiry from Zoë Müller-Øst 林');
});

test('when the finished inquiry could not be sent, the kept answers still reach Heather', async () => {
  await keep({ ...full, draft, page: 3 }); box.mode = 'badlogin'; assert.equal((await ask({ ...full, draft }))[0], 502);
  await assert.rejects(wake(notes[0]), 'tried again later'); assert.equal(storage.files.size, 1);
  box.mode = 'ok'; assert.equal(await wake(notes[0]), 'sent');
  assert.ok((await readLetter(box.letters[0].raw)).text.includes('filled in all 3 pages of the form, but the inquiry was not completed'));
});

test('nothing that happens out of order makes a false or a missing report', async () => {
  const store = connectStore(), mail = mailer(box.options, 'site@example.com'), other = '0f8fad5b-d9cb-469f-a165-70867728950f';
  // Page 1 is saved after page 2.
  await keep({ ...start, services: 'Renovations', page: 2 }); await keep({ ...start, page: 1 });
  assert.deepEqual([await wake(notes[1]), await wake(notes[0])], ['newer page', 'sent']); assert.ok((await readLetter(box.letters[0].raw)).text.includes('Renovations'));
  // The timer cannot be set for page 2: page 1 is still reported.
  notes.length = box.letters.length = 0; await keep({ ...start, page: 1 });
  assert.equal((await progressHandler({ store, remind: async () => { throw new Error('down'); }, limit: wide() })(post(JSON.stringify({ ...start, page: 2 })))).status, 502);
  assert.equal(await wake(notes[0]), 'sent');
  // Page 2 is saved while page 1 is being emailed.
  notes.length = box.letters.length = 0; await keep({ ...start, page: 1 });
  const slow = unfinishedHandler({ store, mail: { ...mail, send: async (letter) => { await keep({ ...start, services: 'Renovations', page: 2 }); return mail.send(letter); } } });
  assert.equal(await slow(notes[0]), 'sent'); assert.equal(await wake(notes[1]), 'sent'); assert.ok((await readLetter(box.letters[1].raw)).text.includes('Renovations'));
  // Finished from a new page load; then a very slow save lands; then deleting fails.
  notes.length = box.letters.length = 0; await keep({ ...start, page: 1 }); let release; const held = new Promise((done) => { release = done; });
  const late = progressHandler({ store: { ...store, save: async (...all) => { await held; return store.save(...all); } }, remind: async (note) => { notes.push(note); }, limit: wide() })(post(JSON.stringify({ ...start, draft: other, page: 3 })));
  while (notes.length < 2) await new Promise((next) => setTimeout(next, 5));
  storage.stuck = true; assert.equal((await ask({ ...full, email: 'Client@Example.org', draft: other }))[0], 200); storage.stuck = false; release(); await late;
  for (const note of notes) assert.equal(await wake(note), 'finished'); assert.equal(box.letters.length, 1);
  // A later, new inquiry from the same person is reported again.
  await new Promise((next) => setTimeout(next, 5)); notes.length = 0; await keep({ ...start, page: 1 }); assert.equal(await wake(notes[0]), 'sent');
});

test('the kept answers are checked like an inquiry', async () => {
  for (const change of [{ draft: undefined }, { draft: '../inquiries/x' }, { draft: 5 }, { page: 0 }, { page: 4 }, { page: '1' }, { page: undefined }, { name: '' }, { email: 'nobody' }, { leaveEmpty: 'x' }]) assert.equal((await keep({ ...start, page: 1, ...change }))[0], 400, JSON.stringify(change));
  assert.equal((await ask({ ...full, draft: 'x' }))[0], 400); assert.equal((await keep({ ...start, page: 1 }, { origin: 'https://other.example' }))[0], 403);
  assert.equal((await progressHandler({ store: null, remind: async () => {} })(post(JSON.stringify({ ...start, page: 1 })))).status, 503);
  assert.equal(notes.length + storage.saves.length + box.letters.length, 0);
});

test('only Vercel can wake the reminder, and vercel.json names the same subject as the code', async () => {
  const settings = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8')), code = await readFile(new URL('../server/services.mjs', import.meta.url), 'utf8');
  const [first] = Object.keys(settings.functions); assert.equal(first, 'api/unfinished.mjs', 'before the general rule, which would otherwise win');
  const [{ type, topic }] = settings.functions[first].experimentalTriggers; assert.equal(type, 'queue/v2beta'); assert.ok(code.includes(`TOPIC = '${topic}'`));
  let worked = 0; const answer = await onReminder(async () => { worked++; })(post(JSON.stringify({ draft, at: 'x' }))); assert.ok(answer.status >= 400); assert.equal(worked, 0);
});

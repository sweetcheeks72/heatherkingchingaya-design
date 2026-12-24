// Runs the real handlers, Nodemailer and @vercel/blob against stand-ins (inquiry_rig.mjs). No email leaves this machine:
// passing here is not proof that Gmail accepts the mailbox's password or that Heather received anything.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { inquiryHandler, limiter, photoHandler, photoType, PHOTO_BYTES, RECIPIENT } from '../server/inquiry.mjs';
import { connectMail, connectStore, gmail, mailer } from '../server/services.mjs';
import { fakeMailbox, fakeStorage, readLetter } from './inquiry_rig.mjs';

let box, storage, upload, send, logged;
const realError = console.error;
const wide = () => limiter(1000, 10);
before(async () => { box = await fakeMailbox(); });
beforeEach(() => {
  storage?.close(); storage = fakeStorage(); box.letters.length = 0; box.mode = 'ok'; logged = [];
  console.error = (...parts) => logged.push(parts.join(' '));
  const store = connectStore(), mail = mailer(box.options, 'site@example.com');
  upload = photoHandler({ store, limit: wide() }); send = inquiryHandler({ store, mail, limit: wide() });
});
after(() => { console.error = realError; storage.close(); box.close(); });

const post = (body, headers = {}) => new Request('https://kc.example/api/x', { method: 'POST', body, headers: { origin: 'https://kc.example', host: 'kc.example', ...headers } });
const jpeg = (size = 500, seed = 1) => { const bytes = Buffer.alloc(size, seed); bytes.set([0xff, 0xd8, 0xff, 0xe0]); return bytes; };
const full = {
  projectType: 'Residential', services: 'Room Refresh, Decor + Styling', rooms: 'Living room, Other (Mudroom)', budget: '$15,000 to $50,000',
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
  for (const part of ['Project type: Residential', 'Support: Room Refresh, Decor + Styling', 'Spaces: Living room, Other (Mudroom)', 'Budget: $15,000 to $50,000', 'Would like to begin: Within 3 months', 'Name: Zoë Müller-Øst 林', 'Email: client@example.org', 'Phone: 555-0100', 'Project location: Dallas', 'First line\nSecond “line” 🌿\n.\nAfter a lone dot', 'Photos: 10 attached']) assert.ok(letter.text.includes(part), part);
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

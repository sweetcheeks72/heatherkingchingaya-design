// The two steps behind "Send inquiry": each photo is kept privately for a moment, then one email carries everything.
import { randomUUID } from 'node:crypto';

// The only address an inquiry can ever go to. Nothing a visitor types changes it.
export const RECIPIENT = 'heather@kingchingaya.com';
// Vercel refuses requests over 4.5 MB, and Gmail refuses emails over 25 MB (18 MB of photos once encoded).
export const PHOTO_LIMIT = 10, PHOTO_BYTES = 4_000_000, TOTAL_BYTES = 18_000_000;
const PHOTO_NAME = /^inquiries\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(?:jpg|png|gif|webp|tif|heic|avif)$/;
const FIELDS = [
  ['projectType', 'Project type', 40], ['services', 'Support', 300], ['rooms', 'Spaces', 700], ['budget', 'Budget', 60],
  ['timeline', 'Would like to begin', 60], ['name', 'Name', 150], ['email', 'Email', 254], ['phone', 'Phone', 40],
  ['location', 'Project location', 200], ['details', 'Space notes', 10_000],
];

export class Refusal extends Error {
  constructor(status, reason) { super(reason); this.status = status; }
}
const reply = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

// Only this site's own pages may use the form.
function sameSite(request) {
  let origin = null;
  try { origin = new URL(request.headers.get('origin')).host; } catch { /* no usable origin */ }
  if (!origin || origin !== (request.headers.get('host') || new URL(request.url).host)) throw new Refusal(403, 'origin');
}

// A light brake for one running copy of the function; the project's firewall rule is the real limit.
export function limiter(most, minutes) {
  const seen = new Map();
  return (request, now = Date.now()) => {
    const visitor = request.headers.get('x-real-ip') || 'unknown', since = now - minutes * 60_000;
    for (const [who, times] of seen) if (times.at(-1) <= since) seen.delete(who);
    const recent = (seen.get(visitor) || []).filter((time) => time > since);
    if (recent.length >= most) throw new Refusal(429, 'too many requests');
    seen.set(visitor, [...recent, now]);
  };
}

async function readBody(request, most) {
  if (Number(request.headers.get('content-length')) > most) throw new Refusal(413, 'too large');
  const parts = []; let size = 0;
  for await (const part of request.body || []) {
    size += part.length;
    if (size > most) throw new Refusal(413, 'too large');
    parts.push(part);
  }
  return Buffer.concat(parts);
}

// The file's own first bytes decide what it is, never its name or the type the browser claims.
export function photoType(bytes) {
  const at = (start, end) => bytes.subarray(start, end).toString('latin1');
  if (at(0, 3) === '\xff\xd8\xff') return ['jpg', 'image/jpeg'];
  if (at(0, 8) === '\x89PNG\r\n\x1a\n') return ['png', 'image/png'];
  if (/^GIF8[79]a$/.test(at(0, 6))) return ['gif', 'image/gif'];
  if (at(0, 4) === 'RIFF' && at(8, 12) === 'WEBP') return ['webp', 'image/webp'];
  if (at(0, 4) === 'II*\0' || at(0, 4) === 'MM\0*') return ['tif', 'image/tiff'];
  if (at(4, 8) === 'ftyp') {
    if (/^avi[fs]$/.test(at(8, 12))) return ['avif', 'image/avif'];
    if (/^(?:hei[cxms]|hev[cx]|mif1|msf1)$/.test(at(8, 12))) return ['heic', 'image/heic'];
  }
  return null;
}

// Failures are logged by kind only: never a name, an address or anything a visitor wrote.
const handle = (step, work) => async (request) => {
  try {
    return reply(200, { ok: true, ...(await work(request)) });
  } catch (error) {
    if (error instanceof Refusal) return reply(error.status, { ok: false, sent: false, reason: error.message });
    console.error(`${step} failed`, error?.code || error?.name || 'unknown');
    return reply(502, { ok: false, sent: error?.notSent ? false : null, reason: 'failed' });
  }
};

/** store: { save(name, bytes, type), read(name, abortSignal) -> Buffer|null, remove(names) } */
export function photoHandler({ store, limit = limiter(60, 10) }) {
  return handle('photo', async (request) => {
    sameSite(request);
    if (!store) throw new Refusal(503, 'not connected');
    limit(request);
    const bytes = await readBody(request, PHOTO_BYTES), type = photoType(bytes);
    if (!type) throw new Refusal(415, 'not a photo');
    const name = `inquiries/${randomUUID()}.${type[0]}`;
    await store.save(name, bytes, type[1]);
    return { photo: name };
  });
}

const oneLine = (text) => text.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').trim();
const manyLines = (text) => text.replace(/\r\n?|\u2028|\u2029/g, '\n').replace(/[^\P{Cc}\n\t]/gu, '').trim();

export function readInquiry(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Refusal(400, 'unreadable');
  // People never see this field; automatic form fillers complete it.
  if (input.leaveEmpty) throw new Refusal(400, 'automatic');
  const answers = {};
  for (const [key, , most] of FIELDS) {
    const value = input[key] ?? '';
    if (typeof value !== 'string' || value.length > most) throw new Refusal(400, key);
    answers[key] = key === 'details' ? manyLines(value) : oneLine(value);
  }
  if (!['Residential', 'Commercial'].includes(answers.projectType)) throw new Refusal(400, 'projectType');
  if (!answers.name) throw new Refusal(400, 'name');
  if (!/^[^\s@]+@[^\s@]+$/.test(answers.email)) throw new Refusal(400, 'email');
  const photos = input.photos ?? [];
  if (!Array.isArray(photos) || photos.length > PHOTO_LIMIT) throw new Refusal(400, 'photos');
  for (const photo of photos) {
    if (typeof photo?.photo !== 'string' || !PHOTO_NAME.test(photo.photo) || typeof photo.name !== 'string') throw new Refusal(400, 'photos');
  }
  if (new Set(photos.map(({ photo }) => photo)).size !== photos.length) throw new Refusal(400, 'photos');
  return { answers, photos };
}

export function letter({ answers, photos }, files, from) {
  const lines = FIELDS.map(([key, label]) => (key === 'details' ? `\n${label}:\n${answers[key] || 'Not specified'}` : `${label}: ${answers[key] || 'Not specified'}`));
  // An unusual address still reaches Heather in the text; only a plain one becomes the reply address.
  const plain = /^[\w!#$%&'*+/=?^`{|}~-]+(?:\.[\w!#$%&'*+/=?^`{|}~-]+)*@(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z\d-]{2,}$/i.test(answers.email);
  return {
    from: { name: 'King Chingaya Design website', address: from }, to: RECIPIENT,
    ...(plain && { replyTo: { name: answers.name, address: answers.email } }),
    subject: `Project inquiry from ${answers.name}`,
    text: `${lines.join('\n')}\n\nPhotos: ${files.length ? `${files.length} attached` : 'None'}\n`,
    attachments: files.map(({ bytes, type }, i) => ({
      filename: `${String(i + 1).padStart(2, '0')} ${oneLine(photos[i].name).replace(/\.\w{1,5}$/, '').replace(/[^\p{L}\p{M}\p{N} _-]+/gu, '-').slice(0, 60).trim() || 'photo'}.${type[0]}`,
      content: bytes, contentType: type[1],
    })),
  };
}

// Failures before the message was handed over, so nothing can have arrived. A connection lost later looks the same at any
// moment, even after Gmail has the message, so that is never called "not sent".
const notSent = (error) => ['EAUTH', 'ENOAUTH', 'EDNS', 'EENVELOPE'].includes(error?.code) || error?.syscall === 'connect';

/** mail: { from, send(letter) -> { accepted } } */
export function inquiryHandler({ store, mail, limit = limiter(8, 10) }) {
  return handle('inquiry', async (request) => {
    sameSite(request);
    if (!mail) throw new Refusal(503, 'not connected');
    limit(request);
    let input;
    try { input = JSON.parse((await readBody(request, 100_000)).toString('utf8')); } catch (error) {
      throw error instanceof Refusal ? error : new Refusal(400, 'unreadable');
    }
    const inquiry = readInquiry(input), names = inquiry.photos.map(({ photo }) => photo);
    if (names.length && !store) throw new Refusal(503, 'not connected');
    try {
      // All photos together get 20 of the function's 60 seconds, which leaves time for the email and an answer.
      const files = [], patience = AbortSignal.timeout(20_000); let total = 0;
      for (const name of names) {
        let bytes;
        try { bytes = await store.read(name, patience); } catch (error) { throw Object.assign(error, { notSent: true }); }
        if (!bytes) throw new Refusal(409, 'photo missing');
        total += bytes.length;
        if (total > TOTAL_BYTES) throw new Refusal(413, 'photos too large');
        files.push({ bytes, type: photoType(bytes) || ['bin', 'application/octet-stream'] });
      }
      let result;
      try { result = await mail.send(letter(inquiry, files, mail.from)); } catch (error) {
        throw Object.assign(error, { notSent: notSent(error) });
      }
      if (!result?.accepted?.includes(RECIPIENT)) throw new Error('not accepted');
      return {};
    } finally {
      // Sent or not, the copies go now; anything missed is removed by the storage itself after a day.
      if (names.length) await store.remove(names).catch((error) => console.error('photo clean-up failed', error?.name || 'unknown'));
    }
  });
}

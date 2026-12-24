// A stand-in for Gmail and for Vercel's storage, so the real sending code and the real packages run without the internet.
import { once } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/** Speaks just enough SMTP for Nodemailer. `mode`: ok | badlogin | refuse | hangup (after the message has been handed over). */
export async function fakeMailbox() {
  const box = { letters: [], mode: 'ok' };
  const server = net.createServer((socket) => {
    let pending = Buffer.alloc(0), data = false, envelope = { from: '', to: [] };
    const say = (line) => socket.write(`${line}\r\n`);
    socket.on('error', () => {}); say('220 rig');
    socket.on('data', (chunk) => {
      pending = Buffer.concat([pending, chunk]);
      for (;;) {
        if (data) {
          const end = pending.indexOf('\r\n.\r\n'); if (end < 0) return;
          const raw = pending.subarray(0, end).toString('latin1').replace(/^\.\./gm, '.');
          pending = pending.subarray(end + 5); data = false;
          if (box.mode === 'hangup') { socket.destroy(); return; }
          box.letters.push({ ...envelope, raw }); envelope = { from: '', to: [] }; say('250 kept'); continue;
        }
        const end = pending.indexOf('\r\n'); if (end < 0) return;
        const line = pending.subarray(0, end).toString(); pending = pending.subarray(end + 2);
        const command = line.slice(0, 4).toUpperCase();
        if (command === 'EHLO') { say('250-rig'); say('250-8BITMIME'); say('250 AUTH PLAIN'); }
        else if (command === 'AUTH') { box.login = Buffer.from(line.split(' ')[2] || '', 'base64').toString().split('\0').slice(1); say(box.mode === 'badlogin' ? '535 no rig-password' : '235 ok'); }
        else if (command === 'MAIL') { envelope.from = line.match(/<(.*?)>/)[1]; say('250 ok'); }
        else if (command === 'RCPT') { if (box.mode === 'refuse') say('550 no <client@example.org> Zoë'); else { envelope.to.push(line.match(/<(.*?)>/)[1]); say('250 ok'); } }
        else if (command === 'DATA') { data = true; say('354 go'); }
        else if (command === 'QUIT') { say('221 bye'); socket.end(); }
        else say('250 ok');
      }
    });
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  box.options = { host: '127.0.0.1', port: server.address().port, secure: false, ignoreTLS: true, auth: { user: 'site@example.com', pass: 'rig-password' } };
  box.close = () => server.close();
  return box;
}

/** Answers the storage package's own requests; everything else is refused, so a test can never reach the internet. */
export function fakeStorage() {
  const real = globalThis.fetch, storage = { files: new Map(), saves: [], removed: [], down: false, stuck: false, key: 'vercel_blob_rw_rigstore_secret' };
  process.env.BLOB_READ_WRITE_TOKEN = storage.key;
  globalThis.fetch = async (input, init = {}) => {
    const request = new Request(input, { ...init, ...(init.body && { duplex: 'half' }) }), url = new URL(request.url);
    if (url.hostname === '127.0.0.1') return real(request);
    // Refused access is reported at once; the package retries other failures for as long as it is allowed to.
    if (storage.stuck && url.pathname.endsWith('/delete')) return new Promise((_, stop) => request.signal.addEventListener('abort', () => stop(request.signal.reason)));
    if (storage.down) return Response.json({ error: { code: 'forbidden' } }, { status: 403 });
    if (request.headers.get('authorization') !== `Bearer ${storage.key}`) return new Response('no', { status: 403 });
    if (url.hostname === 'rigstore.private.blob.vercel-storage.com' && request.method === 'GET') {
      const file = storage.files.get(url.pathname.slice(1));
      return file ? new Response(file.bytes, { headers: { 'content-type': file.type, 'content-length': String(file.bytes.length) } }) : new Response('none', { status: 404 });
    }
    if (request.method === 'PUT') {
      const name = url.searchParams.get('pathname'), headers = Object.fromEntries(request.headers);
      storage.files.set(name, { bytes: Buffer.from(await request.arrayBuffer()), type: headers['x-content-type'] || '' });
      storage.saves.push({ name, headers });
      const at = `https://rigstore.private.blob.vercel-storage.com/${name}`;
      return Response.json({ url: at, downloadUrl: at, pathname: name, contentType: headers['x-content-type'], contentDisposition: 'inline', etag: '"1"' });
    }
    if (request.method === 'POST' && url.pathname.endsWith('/delete')) {
      for (const name of (await request.json()).urls) { storage.files.delete(name.replace(/^https:\/\/[^/]+\//, '')); storage.removed.push(name); }
      return Response.json(null);
    }
    throw new Error(`The rig refuses ${request.method} ${url.origin}${url.pathname}`);
  };
  storage.close = () => { globalThis.fetch = real; delete process.env.BLOB_READ_WRITE_TOKEN; };
  return storage;
}

const TYPES = { html: 'text/html', css: 'text/css', js: 'text/javascript', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', woff2: 'font/woff2' };
/** Serves the built site and passes /api/ requests to the handlers the way Vercel does. */
export async function serveSite(folder, handlers) {
  const server = http.createServer(async (incoming, outgoing) => {
    const url = new URL(incoming.url, `http://${incoming.headers.host}`), handler = handlers[url.pathname];
    try {
      if (handler) {
        const answer = incoming.method === 'POST' ? await handler(new Request(url, { method: 'POST', headers: incoming.headers, body: incoming, duplex: 'half' })) : new Response(null, { status: 405 });
        outgoing.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()));
      } else {
        const file = path.join(folder, path.normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
        const bytes = await readFile(file);
        outgoing.writeHead(200, { 'content-type': TYPES[file.split('.').pop()] || 'application/octet-stream' }).end(bytes);
      }
    } catch { if (!outgoing.headersSent) outgoing.writeHead(404); outgoing.end(); }
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => { server.closeAllConnections(); server.close(); } };
}

/** Python's own mail reader, so the letter is not judged by the package that wrote it. */
export async function readLetter(raw) {
  const { spawnSync } = await import('node:child_process');
  const program = `import sys,json,email,hashlib,base64
from email import policy
m=email.message_from_bytes(sys.stdin.buffer.read(),policy=policy.default)
body=m.get_body(('plain',))
print(json.dumps({'to':str(m['to']),'from':str(m['from']),'replyTo':str(m['reply-to'] or ''),'subject':str(m['subject']),'names':[k.lower() for k in m.keys()],'text':body.get_content(),
'files':[{'name':a.get_filename(),'type':a.get_content_type(),'sha':hashlib.sha256(a.get_content()).hexdigest(),'size':len(a.get_content())} for a in m.iter_attachments()]}))`;
  const run = spawnSync('python3', ['-c', program], { input: Buffer.from(raw, 'latin1'), maxBuffer: 1e8 });
  if (run.status) throw new Error(String(run.stderr));
  const letter = JSON.parse(run.stdout);
  return { ...letter, text: letter.text.replace(/\r\n/g, '\n') };
}

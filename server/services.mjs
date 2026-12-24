// Connects the form to Gmail, to private Vercel storage and to Vercel's timer (Queues). Every secret comes from the project's settings on Vercel.
import nodemailer from 'nodemailer';
import { del, get, put } from '@vercel/blob';
import { handleCallback, send } from '@vercel/queue';
import { PATIENCE_MINUTES } from './inquiry.mjs';
import { setting } from './settings.mjs';

export const gmail = (user, pass) => ({
  host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass },
  connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000,
  disableFileAccess: true, disableUrlAccess: true,
});

export function mailer(options, from) {
  const transport = nodemailer.createTransport(options);
  return { from, transport, send: (message) => transport.sendMail(message) };
}

export function connectMail() {
  // Google shows app passwords in groups of four; the spaces are not part of the password.
  const user = setting('GMAIL_USER'), pass = setting('GMAIL_APP_PASSWORD')?.replace(/\s+/g, '');
  return user && pass ? mailer(gmail(user, pass), user) : null;
}

export function connectStore() {
  if (!setting('BLOB_STORE_ID') && !setting('BLOB_READ_WRITE_TOKEN')) return null;
  return {
    save: (name, bytes, contentType, patience = 20_000) => put(name, bytes, { access: 'private', allowOverwrite: true, contentType, ttlDays: 1, cacheControlMaxAge: 60, abortSignal: AbortSignal.timeout(patience) }),
    async read(name, abortSignal) {
      const found = await get(name, { access: 'private', useCache: false, abortSignal });
      return found?.statusCode === 200 ? Buffer.from(await new Response(found.stream).arrayBuffer()) : null;
    },
    // Short, because the visitor is waiting for the answer; the one-day limit above removes whatever this misses.
    remove: (names) => del(names, { abortSignal: AbortSignal.timeout(3_000) }),
  };
}

// The note carries no answers, only which kept inquiry to look at. The topic's name is repeated in vercel.json.
const TOPIC = 'unfinished-inquiry';
export const remind = (note) => send(TOPIC, note, { delaySeconds: PATIENCE_MINUTES * 60 });
// A mailbox that refuses is asked again every 15 minutes, until the note and the kept answers expire after a day.
export const onReminder = (work) => handleCallback(async (note) => { await work(note); }, {
  retry: (error) => {
    console.error('unfinished inquiry failed', error?.code || error?.name || 'unknown');
    return { afterSeconds: 900 };
  },
});

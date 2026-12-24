// Connects the form to Gmail and to private Vercel storage. Every secret comes from the project's settings on Vercel.
import nodemailer from 'nodemailer';
import { del, get, put } from '@vercel/blob';

const env = (name) => process.env[name]?.trim();

export const gmail = (user, pass) => ({
  host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass },
  connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000,
  disableFileAccess: true, disableUrlAccess: true,
});

export function mailer(options, from) {
  const transport = nodemailer.createTransport(options);
  return { from, send: (message) => transport.sendMail(message) };
}

export function connectMail() {
  // Google shows app passwords in groups of four; the spaces are not part of the password.
  const user = env('GMAIL_USER'), pass = env('GMAIL_APP_PASSWORD')?.replace(/\s+/g, '');
  return user && pass ? mailer(gmail(user, pass), user) : null;
}

export function connectStore() {
  if (!env('BLOB_STORE_ID') && !env('BLOB_READ_WRITE_TOKEN')) return null;
  const patience = () => AbortSignal.timeout(20_000);
  return {
    save: (name, bytes, contentType) => put(name, bytes, { access: 'private', contentType, ttlDays: 1, cacheControlMaxAge: 60, abortSignal: patience() }),
    async read(name) {
      const found = await get(name, { access: 'private', useCache: false, abortSignal: patience() });
      return found?.statusCode === 200 ? Buffer.from(await new Response(found.stream).arrayBuffer()) : null;
    },
    remove: (names) => del(names, { abortSignal: patience() }),
  };
}

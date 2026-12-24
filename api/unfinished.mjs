// Only Vercel's timer can call this (see vercel.json); it has no public address.
import { unfinishedHandler } from '../server/inquiry.mjs';
import { connectMail, connectStore, onReminder } from '../server/services.mjs';

export const POST = onReminder(unfinishedHandler({ store: connectStore(), mail: connectMail() }));

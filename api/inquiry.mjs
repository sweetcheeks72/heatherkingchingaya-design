import { inquiryHandler } from '../server/inquiry.mjs';
import { connectMail, connectStore } from '../server/services.mjs';

export const POST = inquiryHandler({ store: connectStore(), mail: connectMail() });

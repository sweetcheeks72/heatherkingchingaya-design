import { photoHandler } from '../server/inquiry.mjs';
import { connectStore } from '../server/services.mjs';

export const POST = photoHandler({ store: connectStore() });

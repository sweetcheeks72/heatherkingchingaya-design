import { progressHandler } from '../server/inquiry.mjs';
import { connectStore, remind } from '../server/services.mjs';

export const POST = progressHandler({ store: connectStore(), remind });

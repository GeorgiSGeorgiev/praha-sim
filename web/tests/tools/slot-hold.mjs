// Import first in a script that drives a browser: it waits its turn and keeps the PC until it ends.
import { basename } from 'node:path';
import { holdSlot } from './slot.mjs';

await holdSlot(basename(process.argv[1] ?? 'browser'));

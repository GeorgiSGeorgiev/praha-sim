import { ACTION } from './action';
import { DUEL } from './duel';
import { NEON } from './neon';
import type { Draw } from './shapes';
import { SPY } from './spy';

/** The things only one film has. */
export const FILM_PIECES: Record<string, Draw> = { ...SPY, ...ACTION, ...DUEL, ...NEON };

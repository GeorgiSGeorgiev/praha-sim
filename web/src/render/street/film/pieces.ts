import { ACTION } from './action';
import { BALLERINA } from './ballerina';
import { BLADERUNNER } from './bladerunner';
import { BOURNE } from './bourne';
import { CASINO } from './casino';
import { MISSION } from './mission';
import { NEON } from './neon';
import type { Draw } from './shapes';
import { SPY } from './spy';
import { XXX } from './xxx';

/** The things only one film has. */
export const FILM_PIECES: Record<string, Draw> = {
  ...SPY,
  ...ACTION,
  ...BALLERINA,
  ...MISSION,
  ...CASINO,
  ...BOURNE,
  ...XXX,
  ...BLADERUNNER,
  ...NEON,
};

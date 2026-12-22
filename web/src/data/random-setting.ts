// The random-disasters setting (M6b Part 6): off by default, kept in this browser only.
import { PER_DAY, RANDOM_KINDS, type RandomKind, type RandomPace } from '../sim/events/random';
import type { MainToSim } from '../sim/protocol';

const KEY = 'randomDisasters';

export interface RandomSetting {
  on: boolean;
  pace: RandomPace;
  kinds: RandomKind[];
}

/** Floods and city events change the whole city for days: only when ticked. */
const DEFAULT: RandomSetting = {
  on: false,
  pace: 'normal',
  kinds: ['fire', 'crash', 'waterMain', 'tramBreakdown', 'outage'],
};

export function loadRandom(): RandomSetting {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<RandomSetting> | null;
    if (!v) return DEFAULT;
    return {
      on: v.on === true,
      pace: v.pace && v.pace in PER_DAY ? v.pace : DEFAULT.pace,
      kinds: Array.isArray(v.kinds) ? RANDOM_KINDS.filter((k) => v.kinds!.includes(k)) : DEFAULT.kinds,
    };
  } catch {
    return DEFAULT;
  }
}

export function saveRandom(s: RandomSetting): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // private mode: it holds for this visit
  }
}

export function randomCommand(s: RandomSetting): MainToSim {
  return { t: 'random', perDay: s.on ? PER_DAY[s.pace] : 0, kinds: s.kinds };
}

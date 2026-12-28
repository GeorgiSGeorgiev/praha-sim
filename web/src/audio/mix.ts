// The mix, in numbers (no Web Audio here): which group a sound belongs to, how much of the street is heard from high
// up, how distance and snow dull a sound, how much the houses give back, and how loud events press the rest down.
import { kindOf } from './bird-calls';

/** Groups with a level of their own (graph.ts). */
export const GROUPS = ['ambience', 'traffic', 'people', 'nature', 'bells', 'events'] as const;
export type Group = (typeof GROUPS)[number];

const OF: Readonly<Record<Group, readonly string[]>> = {
  ambience: ['city', 'wind', 'storm', 'rain', 'drizzle', 'river', 'bigriver', 'weir', 'leaves'],
  traffic: ['tram', 'train', 'whine', 'squeal', 'trambell', 'traminside', 'car', 'carwet', 'heavy', 'brush', 'motor', 'paddle', 'steamhorn', 'horn', 'jet', 'jetfan', 'rotor', 'doors', 'closet3', 'close15', 'closetrain', 'airbrake', 'works', 'site'], // prettier-ignore
  people: ['market', 'crowd', 'beergarden'],
  nature: ['spring', 'sparrows', 'crickets', 'blackbird', 'nightingale', 'reedwarbler', 'tit', 'gull', 'duck', 'pigeon', 'rook', 'jackdaw', 'swift', 'wings', 'snowstep', 'guitar', 'musicbox', 'jingle', 'stage'], // prettier-ignore
  bells: ['bell', 'strokea', 'loretahour', 'deathbell', 'hourbell', 'cock', 'chime', 'loretaquarter', 'adalbertnoon', 'adalbertring', 'sacredheartring'], // prettier-ignore
  events: ['siren', 'sirenwail', 'sirenphaser', 'sirenhilo', 'sirenfire', 'sirentest', 'thunder', 'fire', 'waterjet', 'shot', 'boom', 'crash'], // prettier-ignore
};
const GROUP_OF = new Map<string, Group>(GROUPS.flatMap((g) => OF[g].map((n): [string, Group] => [n, g])));
/** The group of a sound; an unknown one goes with the events. */
export const groupOf = (name: string): Group => GROUP_OF.get(name) ?? GROUP_OF.get(kindOf(name)) ?? 'events';
export const knownSound = (name: string): boolean => GROUP_OF.has(name) || GROUP_OF.has(kindOf(name));

/** Sounds that carry far or belong to the air: heard from high up as distance alone has it. */
const FAR = new Set(['jet', 'jetfan', 'rotor', 'steamhorn', 'rain', 'drizzle', 'wind', 'storm', 'city', 'swift', 'rook', 'gull', 'jackdaw']); // prettier-ignore

/** What is left of the single sounds of the street `over` metres above it: all of it to 30 m, a tenth at 600 m. */
export function lift(name: string, over: number): number {
  if (FAR.has(name) || FAR.has(kindOf(name))) return 1;
  const g = groupOf(name);
  if (g === 'bells' || g === 'events') return 1;
  return 1 / (1 + (Math.max(0, over - 30) / 170) ** 1.7);
}

/** The bed of the whole city over that height: soft in the street, most between the roofs and 400 m, gone far above. */
export function bedAt(over: number): number {
  const up = Math.min(1, Math.max(0, over - 12) / 130);
  return (0.4 + 0.6 * up * up * (3 - 2 * up)) / (1 + (over / 1500) ** 2);
}

/** Air and corners take the high tones away with distance (Hz); lying snow swallows more of them. */
export function dull(d: number, snow: number): number {
  return Math.max(420, 17000 / (1 + (Math.max(0, d - 8) / 85) ** 1.1)) * (1 - 0.45 * snow);
}

/** How much of the street's echo is added: `walls` 0–1, the share of the horizon houses close off. */
export function echo(walls: number, over: number, snow: number): number {
  return 0.34 * walls ** 1.5 * (1 - 0.6 * snow) * Math.max(0, 1 - over / 60);
}

/** The rest steps back a little under a loud event at the ear (`heard` 0–1): at most by 4 dB. */
export const duck = (heard: number): number => 1 - 0.37 * Math.min(1, Math.max(0, heard - 0.06) / 0.3);

/** Pitch of a source that comes nearer by `ms` metres a second. */
export const doppler = (ms: number): number => 343 / (343 - Math.min(70, Math.max(-70, ms)));

/** Lying snow (cm) as 0–1 of what it does to sound. */
export const snowOf = (cm: number): number => Math.min(1, Math.max(0, cm / 6));

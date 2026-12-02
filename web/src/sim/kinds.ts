// Agent kinds shared by the simulation and the renderer (plain data, no Three.js).
// Sizes in metres: length along the heading, width, height. Colours are sRGB hex.

export const KIND = {
  none: 0,
  car: 1,
  van: 2,
  taxi: 3,
  truck: 4,
  bus: 10,
  trolleybus: 11,
  tram: 12,
  metro: 13,
  train: 14,
  funicular: 15,
  ferry: 16,
  ped: 20,
  // sections with a cab: the head (cab at the front) and the tail (cab at the rear); the middle
  // sections use the plain kind
  tramHead: 41,
  tramTail: 42,
  trainHead: 45,
  trainTail: 46,
  // metro cars by line (the stripe in the line colour): head, middle, tail for A, B, C
  metroA: 50,
  metroB: 53,
  metroC: 56,
} as const;

export type AgentKind = (typeof KIND)[keyof typeof KIND];

export interface KindLook {
  length: number;
  width: number;
  height: number;
  /** Lift above the ground (a ferry floats, a car sits on its wheels). */
  lift: number;
  color: number;
  /** Point-sprite size in metres when far away. */
  sprite: number;
}

const look = (length: number, width: number, height: number, color: number, lift = 0): KindLook => ({
  length,
  width,
  height,
  lift,
  color,
  sprite: Math.max(2.5, Math.min(length, 12)),
});

/**
 * Sizes are typical Prague fleet dimensions. A tram, metro or train car is one section;
 * articulated vehicles are drawn as several sections, each its own agent.
 */
export const KIND_LOOK: Record<number, KindLook> = {
  [KIND.car]: look(4.5, 1.8, 1.45, 0x8a96a3),
  [KIND.van]: look(5.5, 2.0, 2.45, 0xe8e8e4),
  [KIND.taxi]: look(4.7, 1.8, 1.45, 0xe9c84a), // drawn in car colours with a yellow roof sign
  [KIND.truck]: look(8.5, 2.5, 3.4, 0xb9bdb6),
  [KIND.bus]: look(12, 2.55, 3.1, 0xc8402f), // PID livery: red lower body, cream upper band
  [KIND.trolleybus]: look(12, 2.55, 3.1, 0xc8402f),
  [KIND.tram]: look(10.3, 2.46, 3.45, 0xc8382d), // one section of a 31 m 15T (three sections)
  [KIND.metro]: look(19.2, 2.7, 3.6, 0xb8c0c4),
  [KIND.train]: look(26.4, 2.8, 4.6, 0x1f5aa6), // double-deck suburban unit, blue
  [KIND.funicular]: look(13, 2.6, 3.2, 0xb33a2c),
  [KIND.ferry]: look(14, 4.5, 2.4, 0xece9df, -0.6),
  // pedestrians by archetype (peds/archetypes.ts): kind 20 + archetype; colours are typical clothing
  [KIND.ped]: look(0.45, 0.5, 1.72, 0x6a6f78), // tourist
  21: look(0.45, 0.5, 1.74, 0x4c5d7a), // student
  22: look(0.45, 0.5, 1.76, 0x2f3238), // office worker
  23: look(0.5, 0.55, 1.8, 0x1f2d4a), // police patrol
  24: look(0.45, 0.5, 1.75, 0xd2553a), // jogger
  25: look(0.45, 0.5, 1.72, 0x5e6b52), // dog walker (the dog is part of the model)
  26: look(0.45, 0.5, 1.68, 0x8a7a8c), // parent with a pram (the pram is part of the model)
  27: look(0.45, 0.5, 1.64, 0x7d746a), // elderly person
  28: look(0.45, 0.5, 1.7, 0x6f5f74), // shopper (the bags are part of the model)
};

KIND_LOOK[KIND.tramHead] = KIND_LOOK[KIND.tramTail] = KIND_LOOK[KIND.tram]!;
KIND_LOOK[KIND.trainHead] = KIND_LOOK[KIND.trainTail] = KIND_LOOK[KIND.train]!;
/** Metro line colours (the stripe): A green, B yellow, C red (the lines' signage colours). */
export const METRO_LINE_COLORS = [0x00a562, 0xf8b322, 0xe20a16];
METRO_LINE_COLORS.forEach((c, line) => {
  for (let k = 0; k < 3; k++) KIND_LOOK[KIND.metroA + 3 * line + k] = { ...KIND_LOOK[KIND.metro]!, color: c };
});

/** Section kinds of a rail vehicle of n sections: [head, middle, tail]. */
const TRAM_SECTIONS: readonly [number, number, number] = [KIND.tramHead, KIND.tram, KIND.tramTail];
const TRAIN_SECTIONS: readonly [number, number, number] = [KIND.trainHead, KIND.train, KIND.trainTail];
const METRO_SECTIONS: readonly (readonly [number, number, number])[] = [0, 1, 2].map(
  (line) => [KIND.metroA + 3 * line, KIND.metroA + 3 * line + 1, KIND.metroA + 3 * line + 2] as const,
);
const SAME_SECTIONS = new Map<number, readonly [number, number, number]>();

/** Head, middle and tail kinds of a vehicle of `kind` (metro: of line 0–2). Shared arrays, no allocation. */
export function sectionKinds(kind: number, line = 0): readonly [number, number, number] {
  if (kind === KIND.tram) return TRAM_SECTIONS;
  if (kind === KIND.train) return TRAIN_SECTIONS;
  if (kind === KIND.metro) return METRO_SECTIONS[line] ?? METRO_SECTIONS[0]!;
  let s = SAME_SECTIONS.get(kind);
  if (!s) SAME_SECTIONS.set(kind, (s = [kind, kind, kind]));
  return s;
}

/** Pedestrian kinds: 20 + archetype (peds/archetypes.ts). */
export const PED_KINDS = 9;
export function isPedKind(kind: number): boolean {
  return kind >= KIND.ped && kind < KIND.ped + PED_KINDS;
}

// people are small dots far away
for (let k = KIND.ped; k < KIND.ped + PED_KINDS; k++) KIND_LOOK[k]!.sprite = 1.3;

export function kindLook(kind: number): KindLook {
  return KIND_LOOK[kind] ?? KIND_LOOK[KIND.car]!;
}

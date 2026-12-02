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
  [KIND.car]: look(4.4, 1.8, 1.5, 0x8a96a3),
  [KIND.van]: look(5.5, 2.0, 2.4, 0xe8e8e4),
  [KIND.taxi]: look(4.7, 1.8, 1.5, 0xe9c84a),
  [KIND.truck]: look(8.5, 2.5, 3.4, 0xb9bdb6),
  [KIND.bus]: look(12, 2.55, 3.0, 0xc8402f), // PID bus livery is red and white; colour by route later
  [KIND.trolleybus]: look(12, 2.55, 3.2, 0xc8402f),
  [KIND.tram]: look(10.3, 2.46, 3.4, 0xc8382d), // one section of a 31 m 15T (three sections)
  [KIND.metro]: look(19.2, 2.7, 3.6, 0xb8c0c4),
  [KIND.train]: look(26.4, 2.8, 4.2, 0x3b6fb0),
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
};

// people are small dots far away
for (let k = KIND.ped; k < KIND.ped + 8; k++) KIND_LOOK[k]!.sprite = 1.3;

export function kindLook(kind: number): KindLook {
  return KIND_LOOK[kind] ?? KIND_LOOK[KIND.car]!;
}

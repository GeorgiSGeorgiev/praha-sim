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
  // Tatra T3: one 14 m car (cab at the front, a rounded rear end), alone or as a coupled pair
  tramT3: 43,
  /** A short service tram with a tow hook, for a broken-down one (transit/recovery.ts). */
  tramTow: 44,
  // Škoda 52T ForCity Plus: five short sections (head, three middles, tail)
  tram52Head: 47,
  tram52: 48,
  tram52Tail: 49,
  trainHead: 45,
  trainTail: 46,
  // metro cars by line (the stripe in the line colour): head, middle, tail for A, B, C
  metroA: 50,
  metroB: 53,
  metroC: 56,
  // signal heads (sim/lights.ts), one kind per aspect: a light changes kind when it changes aspect
  sigCarRed: 60,
  sigCarAmber: 61,
  sigCarGreen: 62,
  sigTramStop: 63,
  sigTramGo: 64,
  sigPedRed: 65,
  sigPedGreen: 66,
  /** M6 outage: dark heads (no lamp lit). */
  sigCarDark: 67,
  sigPedDark: 68,
  // M5 working vehicles (the 7.5 t rigid truck is `truck`)
  truck35: 70,
  truck18: 71,
  tractor: 72,
  trailer: 73,
  garbage: 74,
  sweeper: 75,
  gritter: 76,
  police: 77,
  tow: 78,
  ambulance: 79,
  // M6 fire service: the pumper-tanker (CAS) and the aerial ladder (AZ / AP)
  fireEngine: 80,
  ladder: 81,
  /** The ladder truck at work: its ladder raised (call-scenes.ts sets it on site). */
  ladderUp: 82,
  // arrow heads beside the main signal head (one kind per aspect, sim/lights.ts); the numbers keep a
  // person's or a car's lift (render/surface.ts: kind & 63)
  sigLeftRed: 84,
  sigLeftAmber: 85,
  sigLeftGreen: 86,
  sigLeftDark: 87,
  sigRightRed: 88,
  sigRightAmber: 89,
  sigRightGreen: 90,
  sigRightDark: 91,
  /** A street-washing tanker: out on the streets a flood has left muddy (flood-state.ts `muddy`). */
  washer: 95,
  // two-wheelers in the traffic, each drawn with its rider (render/agents/riders.ts); people on
  // bicycles on the cycle paths are people (peds/cyclists.ts, kind 29)
  motorcycle: 96,
  moped: 97,
  bicycle: 98,
  escooter: 99,
  // M9 part 10: bodies of private cars (`car` is the liftback), and the rare guests among them
  carSmall: 100,
  suv: 101,
  estate: 102,
  saloon: 103,
  sportRed: 110,
  hyper: 111,
  sportSaloon: 112,
  classicBritish: 113,
  classicItalian: 114,
  /** Open two-seater: its soft top follows the season and the weather (render/agents/agent-layer.ts). */
  roadster: 115,
  /** Only at film shoots, never in the traffic: an American coupé of the sixties, a tiny classic city car. */
  muscle: 116,
  mini: 117,
  /** The coupé once its roof has been blown off. */
  muscleOpen: 118,
  /** At film shoots: a large modern two-door. */
  coupe: 119,
  // M9 part 11: Tatra T6A5 (one car; runs as a pair) and Škoda 14T (five sections: head, middle ones, tail)
  tramT6: 120,
  tram14Head: 121,
  tram14: 122,
  tram14Tail: 123,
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

/** A gritter with its blade (m): the blade reaches BLADE_M ahead of the lorry. */
export const GRITTER_LORRY_M = 9;
export const BLADE_M = 0.65;
const GRITTER_LEN = GRITTER_LORRY_M + BLADE_M;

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
  // typical sizes of each class (estimates)
  [KIND.carSmall]: look(3.75, 1.7, 1.5, 0x8a96a3),
  [KIND.suv]: look(4.6, 1.88, 1.67, 0x8a96a3),
  [KIND.estate]: look(4.7, 1.82, 1.47, 0x8a96a3),
  [KIND.saloon]: look(4.8, 1.84, 1.44, 0x8a96a3),
  [KIND.sportRed]: look(4.55, 1.94, 1.2, 0xc0130f),
  [KIND.hyper]: look(4.46, 1.99, 1.22, 0x2f6fb0),
  [KIND.sportSaloon]: look(4.6, 1.82, 1.39, 0x3f78b5),
  [KIND.classicBritish]: look(4.45, 1.66, 1.23, 0x173c2a),
  [KIND.classicItalian]: look(3.71, 1.74, 1.13, 0xd8cdb4),
  [KIND.roadster]: look(3.97, 1.7, 1.22, 0xa3161a),
  [KIND.muscle]: look(5.2, 1.92, 1.35, 0x2c1226),
  [KIND.muscleOpen]: look(5.2, 1.92, 1.35, 0x2c1226),
  [KIND.coupe]: look(4.75, 1.89, 1.36, 0xb9a27c),
  [KIND.mini]: look(3.05, 1.42, 1.35, 0xa3161a),
  [KIND.van]: look(5.5, 2.0, 2.45, 0xe8e8e4),
  [KIND.taxi]: look(4.7, 1.8, 1.45, 0xe9c84a), // drawn in car colours with a yellow roof sign
  [KIND.truck]: look(8.5, 2.5, 3.4, 0xb9bdb6),
  [KIND.bus]: look(12, 2.55, 3.1, 0xc8402f), // PID livery: red lower body, cream upper band
  [KIND.trolleybus]: look(12, 2.55, 3.1, 0xc8402f),
  [KIND.tram]: look(10.3, 2.46, 3.45, 0xc8382d), // one section of a 31 m 15T (three sections)
  // tram_fleet.yaml: T3 14.0 × 2.5 × 3.05 m; 52T 31.99 m in five sections (equal split, estimate)
  [KIND.tramT3]: look(14.0, 2.5, 3.05, 0xc8382d),
  [KIND.tramTow]: look(9.5, 2.5, 3.05, 0xe2a01e), // yellow service livery and size: estimates
  [KIND.tram52]: look(6.3, 2.5, 3.6, 0xc8382d),
  [KIND.tramT6]: look(14.7, 2.5, 3.15, 0xd23a2a),
  [KIND.tram14]: look(5.95, 2.46, 3.5, 0xd2422f), // (equal split of the length, estimate)
  [KIND.metro]: look(19.2, 2.7, 3.6, 0xb8c0c4),
  [KIND.train]: look(26.4, 2.8, 4.6, 0x1f5aa6), // double-deck suburban unit, blue
  [KIND.funicular]: look(13, 2.6, 3.2, 0xb33a2c),
  [KIND.ferry]: look(14, 4.5, 2.4, 0xece9df, -0.6),
  // pedestrians by archetype (peds/archetypes.ts): kind 20 + archetype; colours are typical clothing
  // working vehicles: plain colours, no liveries or logos (municipal orange, recovery yellow)
  [KIND.truck35]: look(6.9, 2.2, 3.1, 0xe8e8e4),
  [KIND.truck18]: look(10.0, 2.55, 3.7, 0xb9bdb6),
  [KIND.tractor]: look(6.1, 2.55, 3.95, 0x8a96a3),
  [KIND.trailer]: look(13.6, 2.55, 4.0, 0xcfd2d0), // the far box in the curtain colour
  [KIND.garbage]: look(9.3, 2.55, 3.5, 0xe5782a),
  [KIND.sweeper]: look(4.8, 2.1, 2.5, 0xe5782a), // over its brushes (the body is 1.6 m)
  [KIND.gritter]: look(GRITTER_LEN, 2.8, 3.3, 0xe5782a), // over its plough blade (the lorry: 9 m, 2.55 m)
  [KIND.washer]: look(8.5, 2.5, 3.1, 0xe5782a),
  [KIND.police]: look(4.7, 1.8, 1.5, 0xc7cbcf),
  [KIND.tow]: look(8.0, 2.55, 3.1, 0xe0b21c),
  [KIND.ambulance]: look(6.0, 2.05, 2.7, 0xf1f1ee),
  // HZS red, no lettering (typical sizes: a CAS 20 on a two-axle chassis, a ladder on a three-axle one)
  [KIND.fireEngine]: look(8.5, 2.5, 3.2, 0xb8201f),
  [KIND.ladder]: look(10.5, 2.5, 3.5, 0xb8201f),
  [KIND.ladderUp]: look(10.5, 2.5, 3.5, 0xb8201f),
  [KIND.ped]: look(0.45, 0.5, 1.72, 0x6a6f78), // tourist
  21: look(0.45, 0.5, 1.74, 0x4c5d7a), // student
  22: look(0.45, 0.5, 1.76, 0x2f3238), // office worker
  23: look(0.5, 0.55, 1.8, 0x1f2d4a), // police patrol
  24: look(0.45, 0.5, 1.75, 0xd2553a), // jogger
  25: look(0.45, 0.5, 1.72, 0x5e6b52), // dog walker (the dog is part of the model)
  26: look(0.45, 0.5, 1.68, 0x8a7a8c), // parent with a pram (the pram is part of the model)
  27: look(0.45, 0.5, 1.64, 0x7d746a), // elderly person
  28: look(0.45, 0.5, 1.7, 0x6f5f74), // shopper (the bags are part of the model)
  // peds/street-life.ts: a person without a home, one on the way home from a bar, a busker
  30: look(0.45, 0.5, 1.72, 0x4b4f57),
  31: look(0.45, 0.5, 1.74, 0x5a4a6e),
  32: look(0.45, 0.5, 1.75, 0x8c3b32),
  33: look(0.4, 0.45, 1.36, 0xf0a04b), // a child of a school class
  29: look(1.8, 0.6, 1.74, 0x3c6e71), // cyclist on a path, riding or pushing the bicycle
  // two_wheelers.yaml: bicycle 1.8 m (TP 179), the other sizes are estimates
  [KIND.motorcycle]: look(2.1, 0.8, 1.15, 0x2b2d31),
  [KIND.moped]: look(1.8, 0.7, 1.1, 0xb6bcc2),
  [KIND.bicycle]: look(1.8, 0.6, 1.05, 0x3c6e71),
  [KIND.escooter]: look(1.15, 0.45, 1.15, 0x2b2d31),
};

KIND_LOOK[KIND.tramHead] = KIND_LOOK[KIND.tramTail] = KIND_LOOK[KIND.tram]!;
KIND_LOOK[KIND.tram14Head] = KIND_LOOK[KIND.tram14Tail] = KIND_LOOK[KIND.tram14]!;
KIND_LOOK[KIND.tram52Head] = KIND_LOOK[KIND.tram52Tail] = KIND_LOOK[KIND.tram52]!;
KIND_LOOK[KIND.trainHead] = KIND_LOOK[KIND.trainTail] = KIND_LOOK[KIND.train]!;
/** Metro line colours (the stripe): A green, B yellow, C red (the lines' signage colours). */
/**
 * Articulated lorry (KIND.tractor pulling KIND.trailer): the tractor's fifth wheel lies FIFTH_WHEEL_M
 * behind its middle, the trailer's kingpin TRAILER_KINGPIN_M behind its front, and its axle group
 * TRAILER_AXLE_M in front of its rear. ARTIC_LEN: front of the tractor to the back of the trailer.
 */
export const FIFTH_WHEEL_M = 1.25;
export const TRAILER_KINGPIN_M = 1.4;
export const TRAILER_AXLE_M = 2.5;
export const ARTIC_LEN =
  KIND_LOOK[KIND.tractor]!.length / 2 + FIFTH_WHEEL_M - TRAILER_KINGPIN_M + KIND_LOOK[KIND.trailer]!.length;

/** Emergency and recovery units (police, tow truck, ambulance, fire engine, ladder): sent to scenes. */
export function isUnitKind(kind: number): boolean {
  return kind === KIND.police || kind === KIND.tow || (kind >= KIND.ambulance && kind <= KIND.ladderUp);
}

/** Length a vehicle of this kind takes in its lane (m): its body, or a lorry with its trailer. */
export function laneLength(kind: number): number {
  return kind === KIND.tractor ? ARTIC_LEN : (KIND_LOOK[kind] ?? KIND_LOOK[KIND.car]!).length;
}

export const METRO_LINE_COLORS = [0x00a562, 0xf8b322, 0xe20a16];
METRO_LINE_COLORS.forEach((c, line) => {
  for (let k = 0; k < 3; k++) KIND_LOOK[KIND.metroA + 3 * line + k] = { ...KIND_LOOK[KIND.metro]!, color: c };
});

/** Pedestrian kinds: 20 + archetype (peds/archetypes.ts). */
export const PED_KINDS = 14;
export function isPedKind(kind: number): boolean {
  return kind >= KIND.ped && kind < KIND.ped + PED_KINDS;
}

/** The rare guests among the cars. */
export const RARE_CARS = [KIND.sportRed, KIND.hyper, KIND.sportSaloon, KIND.classicBritish, KIND.classicItalian, KIND.roadster] as const; // prettier-ignore
/** A private car of any body. */
export function isCarKind(kind: number): boolean {
  return (
    kind === KIND.car || (kind >= KIND.carSmall && kind <= KIND.saloon) || isRareCar(kind) || isFilmCar(kind)
  );
}
/** A car that is only there for a film. */
export function isFilmCar(kind: number): boolean {
  return kind >= KIND.muscle && kind <= KIND.coupe;
}
export function isRareCar(kind: number): boolean {
  return kind >= KIND.sportRed && kind <= KIND.roadster;
}

/** A person on two wheels, on a path or in the traffic. */
export function isRiderKind(kind: number): boolean {
  return kind === KIND.ped + 9 || (kind >= KIND.motorcycle && kind <= KIND.escooter);
}

/** A bicycle or a scooter with the rights of one: slow, at the edge of its lane (traffic/two-wheel.ts). */
export function isSlowKind(kind: number): boolean {
  return kind === KIND.bicycle || kind === KIND.escooter;
}
for (let k = KIND.motorcycle; k <= KIND.escooter; k++) KIND_LOOK[k]!.sprite = 1.3;

// people are small dots far away
for (let k = KIND.ped; k < KIND.ped + PED_KINDS; k++) KIND_LOOK[k]!.sprite = 1.3;

// signal poles: length is the head's depth along the way it faces, height the pole with its head
for (let k = KIND.sigCarRed; k <= KIND.sigCarGreen; k++) KIND_LOOK[k] = look(0.35, 0.35, 3.6, 0x2a2c2f);
for (let k = KIND.sigTramStop; k <= KIND.sigTramGo; k++) KIND_LOOK[k] = look(0.35, 0.35, 3.9, 0x2a2c2f);
for (let k = KIND.sigPedRed; k <= KIND.sigPedGreen; k++) KIND_LOOK[k] = look(0.3, 0.3, 2.9, 0x2a2c2f);
KIND_LOOK[KIND.sigCarDark] = KIND_LOOK[KIND.sigCarRed]!;
KIND_LOOK[KIND.sigPedDark] = KIND_LOOK[KIND.sigPedRed]!;

for (let k = KIND.sigLeftRed; k <= KIND.sigRightDark; k++) KIND_LOOK[k] = KIND_LOOK[KIND.sigCarRed]!;

/** Signal heads (fixtures: drawn near only, never an obstacle). */
export function isSignalKind(kind: number): boolean {
  return (
    (kind >= KIND.sigCarRed && kind <= KIND.sigPedDark) ||
    (kind >= KIND.sigLeftRed && kind <= KIND.sigRightDark)
  );
}

export function kindLook(kind: number): KindLook {
  return KIND_LOOK[kind] ?? KIND_LOOK[KIND.car]!;
}

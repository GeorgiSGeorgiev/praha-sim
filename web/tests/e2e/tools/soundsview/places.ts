// Typical places for tests/e2e/tools/sounds.mjs: small made-up scenes (how many cars, trams and people are there is an
// estimate), so that the sounds can be rendered and compared without the city's data.
import { Flock, FLOCKS } from '../../../../src/core/birds';
import { wgs84ToLocal } from '../../../../src/core/coords';
import { KIND } from '../../../../src/sim/kinds';

/** Something that moves: kind, start, speed along x at time t, and where a line begins again. */
interface Mover {
  kind: number;
  x: number;
  z: number;
  v: (t: number) => number;
  back?: number;
}
export interface Place {
  id: string;
  /** Local time (ISO), seconds to render. */
  from: string;
  s: number;
  ear: (t: number) => { x: number; y: number; z: number; over: number };
  movers: Mover[];
  flocks?: string[];
  thunder?: number;
  /** What the soundscape reads besides (SoundWorld). */
  world: Record<string, unknown>;
}

const at = (x: number, z: number, y: number) => () => ({ x, y, z, over: y });
const line = (n: number, z: number, v: number, kinds: number[], gap = 34, x0 = -300): Mover[] =>
  Array.from({ length: n }, (_, i) => {
    const own = v * (0.9 + 0.2 * ((i * 0.37) % 1));
    return { kind: kinds[i % kinds.length]!, x: x0 + i * gap, z, v: () => own, back: n * gap };
  });
const folk = (n: number, x: number, z: number, r: number, v = 1.1): Mover[] =>
  Array.from({ length: n }, (_, i) => {
    const a = i * 2.4;
    const d = r * Math.sqrt((i + 0.5) / n);
    return { kind: KIND.ped, x: x + d * Math.cos(a), z: z + d * Math.sin(a), v: (t) => (i % 3 ? v * Math.sign(Math.sin(t / 9 + i)) : 0) }; // prettier-ignore
  });
const grove = (n: number, x: number, z: number, r: number): number[] =>
  Array.from({ length: n }, (_, i) => {
    const a = i * 2.4;
    const d = 6 + r * Math.sqrt(i / n);
    return [x + d * Math.cos(a), 7, z + d * Math.sin(a)];
  }).flat();
/** Points along a river that runs beside z = d, its water 6 m below. */
const river = (d: number, x = 0): Float32Array => new Float32Array(Array.from({ length: 41 }, (_, i) => [x + i * 20 - 400, -6, d]).flat()); // prettier-ignore

const MIX = [KIND.car, KIND.carSmall, KIND.van, KIND.suv, KIND.car, KIND.estate, KIND.taxi];
const ponds = wgs84ToLocal(50.1068, 14.4187); // the ponds in Stromovka
const oldTown = FLOCKS.find((f) => f.id === 'pigeons-old-town-square')!;
const weir = FLOCKS.find((f) => f.id === 'gulls-old-town-weir')!;

export const PLACES: Place[] = [
  {
    id: 'square-noon',
    from: '2027-06-08T11:59:30+02:00',
    s: 50,
    ear: at(oldTown.x + 14, oldTown.z + 10, 4),
    movers: [
      ...folk(140, oldTown.x + 10, oldTown.z, 40),
      ...line(6, oldTown.z + 190, 7, MIX, 70, oldTown.x - 200),
    ],
    flocks: ['pigeons-old-town-square', 'swifts-old-town'],
    world: { month: 6, hour: 12, sun: 0.45, temp: 22, wind: 3, walls: 0.55, trees: grove(4, oldTown.x + 30, oldTown.z - 20, 10), woods: 4 }, // prettier-ignore
  },
  {
    id: 'bridge-dawn',
    from: '2027-05-11T05:20:00+02:00',
    s: 30,
    ear: at(weir.x + 40, weir.z - 170, 5),
    movers: folk(5, weir.x + 40, weir.z - 170, 25),
    flocks: ['swans-kampa', 'jackdaws-bridge', 'mallards-weir'],
    world: { month: 5, hour: 5.4, sun: 0.02, temp: 9, wind: 2, walls: 0, river: river(weir.z - 172, weir.x), weirs: [{ x: weir.x, y: -5, z: weir.z, id: 'w' }], trees: grove(6, weir.x - 85, weir.z - 175, 14), woods: 0.7 }, // prettier-ignore
  },
  {
    id: 'bridge-crowd',
    from: '2027-06-12T16:20:00+02:00',
    s: 30,
    ear: at(weir.x + 40, weir.z - 170, 5),
    movers: folk(150, weir.x + 44, weir.z - 172, 42),
    flocks: ['swans-kampa', 'gulls-old-town-weir'],
    world: { month: 6, hour: 16.4, sun: 0.7, temp: 24, wind: 3, walls: 0, river: river(weir.z - 172, weir.x), weirs: [{ x: weir.x, y: -5, z: weir.z, id: 'w' }], trees: grove(6, weir.x - 85, weir.z - 175, 14), woods: 0.7 }, // prettier-ignore
  },
  {
    id: 'weir',
    from: '2027-06-08T10:10:00+02:00',
    s: 20,
    ear: at(0, 0, 4),
    movers: folk(3, 10, 5, 12),
    world: {
      month: 6,
      hour: 10,
      sun: 0.3,
      wind: 2,
      river: river(9),
      weirs: [{ x: 0, y: -5, z: 16, id: 'w' }],
    },
  },
  {
    id: 'main-road',
    from: '2027-03-09T17:05:00+01:00',
    s: 30,
    ear: at(0, 0, 3),
    movers: [
      ...line(16, 9, 12, MIX, 26),
      ...line(16, 13, 11.5, MIX, 27, -290),
      ...line(3, 17, 10, [KIND.bus, KIND.truck, KIND.truck18], 160, -260),
      { kind: KIND.tramHead, x: -160, z: 22, v: (t) => (t < 14 ? 10 : t < 24 ? 0 : 5), back: 400 },
      { kind: KIND.tramT3, x: 210, z: 25, v: () => -9, back: 400 },
      ...folk(12, 0, -3, 20),
    ],
    world: {
      month: 3,
      hour: 17.1,
      sun: 0.95,
      temp: 7,
      wind: 3,
      walls: 0.6,
      stops: new Float32Array([-20, 20]),
    },
  },
  {
    id: 'rain-night',
    from: '2027-10-12T23:10:00+02:00',
    s: 30,
    ear: at(0, 0, 3),
    movers: [...line(4, 8, 11, MIX, 110), { kind: KIND.tram52Head, x: -150, z: 12, v: () => 9, back: 400 }],
    world: { month: 10, hour: 23.2, sun: 1.5, day: false, temp: 9, wind: 5, rain: 3, wet: 1, walls: 0.6, trees: grove(8, 15, -10, 20), woods: 8 }, // prettier-ignore
  },
  {
    id: 'spring-park',
    from: '2027-05-11T06:40:00+02:00',
    s: 30,
    ear: at(ponds.x, ponds.z, 3),
    movers: folk(4, ponds.x, ponds.z, 25),
    world: { month: 5, hour: 6.7, sun: 0.1, temp: 12, wind: 3, green: true, trees: grove(40, ponds.x, ponds.z, 45), woods: 40 }, // prettier-ignore
  },
  {
    id: 'winter-market',
    from: '2026-12-19T16:30:00+01:00',
    s: 30,
    ear: at(0, 0, 3),
    movers: [...folk(110, 0, 4, 30), ...line(5, 160, 6, MIX, 80)],
    world: { month: 12, hour: 16.5, sun: 1.05, day: false, temp: -2, wind: 2, snow: 7, wet: 0.4, walls: 0.5, fairs: [{ id: 'x', kind: 'xmas', x: 6, z: 14, busy: 0.8 }] }, // prettier-ignore
  },
  {
    id: 'high-above',
    from: '2027-06-08T14:10:00+02:00',
    s: 20,
    ear: at(0, 0, 500),
    movers: [...line(30, 0, 11, MIX), ...line(30, 200, 11, MIX), ...line(5, 60, 9, [KIND.tramHead], 200)],
    world: { month: 6, hour: 14.2, sun: 0.6, temp: 24, wind: 4, river: river(100) },
  },
  {
    id: 'rescue',
    from: '2027-06-08T14:20:00+02:00',
    s: 26,
    ear: at(0, 0, 3),
    movers: [
      ...line(6, 9, 9, MIX, 60),
      { kind: KIND.fireEngine, x: -210, z: 8, v: () => 14 },
      { kind: KIND.police, x: -170, z: 8, v: () => 15 },
    ],
    world: { month: 6, hour: 14.4, sun: 0.6, wind: 2, walls: 0.7, blue: 'rescue' },
  },
  {
    id: 'fire',
    from: '2027-06-08T14:20:00+02:00',
    s: 24,
    ear: at(0, 0, 8),
    movers: line(3, 70, 9, MIX, 90),
    world: { month: 6, hour: 14.4, sun: 0.6, wind: 2, walls: 0.6, fires: [{ id: 1, x: 34, z: -14, heat: 0.6 }], water: 9 }, // prettier-ignore
  },
  {
    id: 'storm',
    from: '2027-07-08T19:10:00+02:00',
    s: 30,
    ear: at(0, 0, 3),
    movers: line(5, 9, 9, MIX, 90),
    thunder: 1,
    world: { month: 7, hour: 19.2, sun: 0.9, temp: 17, wind: 13, rain: 14, wet: 1, walls: 0.4, trees: grove(40, 0, -20, 30), woods: 40 }, // prettier-ignore
  },
  {
    id: 'summer-night',
    from: '2027-08-10T23:20:00+02:00',
    s: 20,
    ear: at(0, 0, 3),
    movers: line(2, 130, 11, MIX, 140),
    world: { month: 8, hour: 23.3, sun: 1.4, day: false, temp: 19, wind: 1.5, green: true, trees: grove(40, 0, 0, 40), woods: 40 }, // prettier-ignore
  },
  {
    id: 'tram-stop',
    from: '2027-06-08T10:20:00+02:00',
    s: 34,
    ear: at(0, 0, 2.5),
    movers: [
      { kind: KIND.tramT3, x: -90, z: 7, v: (t) => Math.max(0, t < 8 ? 9 : t < 14 ? 9 - 1.5 * (t - 8) : t < 24 ? 0 : Math.min(11, 1.2 * (t - 24))) },
      ...folk(10, 0, 2, 12),
    ], // prettier-ignore
    world: {
      month: 6,
      hour: 10.3,
      sun: 0.35,
      wind: 2,
      walls: 0.5,
      stops: new Float32Array([5, 4]),
      leaving: 1,
    },
  },
  {
    id: 'road-works',
    from: '2027-06-08T10:20:00+02:00',
    s: 24,
    ear: at(0, 0, 3),
    movers: line(4, 24, 9, MIX, 110),
    world: { month: 6, hour: 10.3, sun: 0.35, wind: 2, walls: 0.6, works: [{ id: 1, x: 12, z: 14 }] },
  },
  {
    id: 'tram-ride',
    from: '2027-06-08T10:20:00+02:00',
    s: 20,
    ear: (t) => ({ x: -90 + 9 * t, y: 30, z: 40, over: 30 }),
    movers: [{ kind: KIND.tramHead, x: -90, z: 7, v: () => 9 }, ...line(8, 12, 8, MIX, 60)],
    world: { month: 6, hour: 10.3, sun: 0.35, wind: 2, walls: 0.3, ride: 1 },
  },
  {
    id: 'aircraft',
    from: '2027-05-11T10:10:00+02:00',
    s: 30,
    ear: at(0, 0, 2),
    movers: folk(3, 0, 0, 15),
    world: { month: 5, hour: 10.2, sun: 0.35, temp: 15, wind: 1, walls: 0.2, flies: 1 },
  },
  {
    id: 'flight',
    from: '2027-05-11T10:10:00+02:00',
    s: 30,
    ear: (t) => {
      const over = 3 + 700 * Math.sin((Math.PI * t) / 30) ** 2;
      return { x: 12 * t, y: over, z: 0, over };
    },
    movers: [
      ...line(16, 9, 12, MIX, 26),
      { kind: KIND.tramHead, x: -160, z: 22, v: () => 9, back: 600 },
      ...folk(60, 150, 0, 40),
    ],
    world: { month: 5, hour: 10.2, sun: 0.35, temp: 15, wind: 4, walls: 0.5, trees: grove(40, 60, -20, 30), woods: 40 }, // prettier-ignore
  },
];

/** A place as it runs: the agents move, the flocks fly. */
export class Scene {
  readonly world: Record<string, unknown>;
  private readonly flocks: Flock[];
  private readonly n: number;
  private readonly a: { n: number; id: Uint32Array; kind: Uint8Array; flags: Uint8Array; pos: Float32Array; presence: Float32Array }; // prettier-ignore

  constructor(private readonly p: Place) {
    const n = (this.n = p.movers.length);
    this.a = { n, id: new Uint32Array(n), kind: new Uint8Array(n), flags: new Uint8Array(n), pos: new Float32Array(4 * n), presence: new Float32Array(n).fill(1) }; // prettier-ignore
    p.movers.forEach((m, i) => {
      this.a.id[i] = i + 1;
      this.a.kind[i] = m.kind;
      this.a.pos.set([m.x, 0, m.z, m.v(0) < 0 ? Math.PI : 0], 4 * i);
    });
    this.flocks = (p.flocks ?? []).map((id, i) => {
      const f = FLOCKS.find((x) => x.id === id)!;
      const F = new Flock(f, 5 + i);
      const y = f.rest === 'water' ? -6 : 0;
      F.place(() => y, y, 3);
      F.up.fill(1);
      return F;
    });
    this.world = {
      agents: this.a, boats: [], flocks: this.flocks, weirs: [], river: null, fairs: [], fires: [], jets: [], works: [], sites: [], air: [],
      ground: () => 0, blue: [], leaving: [], stops: null, trees: [], woods: 0, green: false, walls: 0, ride: 0, murmur: true,
      rain: 0, wind: 0, temp: 18, snow: 0, wet: 0, day: true, sun: 0.5, month: 6, hour: 12, ...p.world,
    }; // prettier-ignore
    if (p.world['blue']) this.world['blue'] = [];
  }

  step(t: number, dt: number): void {
    const { pos, id, kind } = this.a;
    for (let i = 0; i < this.n; i++) {
      const m = this.p.movers[i]!;
      pos[4 * i]! += m.v(t) * dt;
      if (m.back && Math.abs(pos[4 * i]! - m.x) > m.back) {
        pos[4 * i]! -= Math.sign(m.v(t)) * m.back;
        id[i]! += 1000;
      }
    }
    for (const F of this.flocks) F.step(dt, dt, F.f.n);
    // (the tram at the stop leaves 24 s after the beginning)
    if (this.p.world['leaving']) this.world['leaving'] = t > 14 && t < 24 ? [id[0]!, 24 - t] : [];
    // (an airliner climbs over the listener, nearest after 13 s)
    if (this.p.world['flies'])
      this.world['air'] = [{ id: 'a', sound: 'jet', x: 78 * (t - 13), y: 420 + 6 * t, z: 160, power: 1 }];
    // (the crew opens the nozzle after nine seconds)
    if (this.p.world['water'])
      this.world['jets'] = [{ id: 0, x: 22, y: 1.3, z: 2, tx: 33, tz: -10, on: Math.min(1, Math.max(0, (t - 9) / 1.5)) }]; // prettier-ignore
    if (this.p.world['blue'])
      this.world['blue'] = Array.from({ length: this.n }, (_, i) => i)
        .filter((i) => kind[i] === KIND.police || kind[i] === KIND.fireEngine)
        .map((i) => id[i]!);
  }
}

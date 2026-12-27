// Machines, steam, aircraft and fire. Rhythms and the balance of low and high tones were measured on recordings that are
// not ours to use (docs/SOUND_ROUND_REPORT.md); what sounds here is computed.
import { level, SR } from './samples';
import { arch, call, hum, knocks, lay, mix, noise, room, secs, TAU, type Make } from './synth-kit';

type R = Parameters<Make>[0];

/** One blow of a hydraulic hammer: a crack over everything, a thump in the ground, a short ring of the chisel. */
function blow(r: R): Float32Array {
  const s = 0.075;
  const [crack, grit, thump, ring] = [noise(r, s, 500, 9000, false), noise(r, s, 350, 1100, false), noise(r, s, 120, 330, false), noise(r, s, 4300, 6200, false)]; // prettier-ignore
  const a = secs(s);
  for (let i = 0; i < a.length; i++) {
    const t = i / SR;
    const up = Math.min(1, t * 2500);
    a[i] = up * (1.0 * crack[i]! * Math.exp(-t / 0.009) + 0.95 * grit[i]! * Math.exp(-t / 0.018) + 0.45 * thump[i]! * Math.exp(-t / 0.024) + 0.4 * ring[i]! * Math.exp(-t / 0.014)); // prettier-ignore
  }
  return level(a);
}

/** The diesel of an excavator: knocks of its cylinders in a low growl. */
function diesel(r: R, s: number, hz: number): Float32Array {
  const a = noise(r, s, 90, 420);
  const n = Math.round(s * hz) / s;
  for (let i = 0; i < a.length; i++) a[i]! *= 0.35 + 0.65 * (0.5 + 0.5 * Math.cos((TAU * n * i) / SR)) ** 3;
  return mix([a, 1], [hum(s, [[n, 0.6], [2 * n, 1], [3 * n, 0.5], [4 * n, 0.35]]), 0.35], [noise(r, s, 420, 1600), 0.12]); // prettier-ignore
}

export const MACHINES = {
  /** Breaking up asphalt: goes of the hammer at 17 blows a second, between them the engine and falling pieces. */
  works: (r) => {
    const s = 19;
    const a = secs(s);
    const some = Array.from({ length: 7 }, () => blow(r));
    for (const [at, n] of [
      [0.8, 62],
      [6.9, 21],
      [10.2, 84],
    ] as const)
      // prettier-ignore
      for (let k = 0, t = at; k < n; k++) {
        // (it takes hold in the first blows, and bites unevenly)
        lay(a, some[r.int(0, some.length)]!, t, Math.min(1, 0.55 + 0.15 * k) * r.range(0.62, 1));
        t += r.range(0.055, 0.0612);
      }
    return room(mix([a, 1], [diesel(r, s, 34), 0.16], [knocks(r, s, 2.2, [500, 1800], [0.006, 0.03]), 0.2]), 0.5, 0.22, true); // prettier-ignore
  },
  /** A building site from the street: an engine, blows on timber and on steel, something set down, a shovel in gravel. */
  site: (r) => {
    const s = 21;
    const hammer = secs(s);
    // someone drives in nails: a few blows in a row, a rest
    for (const [at, n, every] of [[1.2, 5, 0.52], [7.6, 4, 0.47], [15.1, 6, 0.55]] as const) // prettier-ignore
      for (let k = 0; k < n; k++)
        lay(hammer, mix([noise(r, 0.12, 320, 1500, false), 1], [noise(r, 0.12, 1500, 5200, false), 0.4]).map((v, i) => v * Math.exp(-i / (0.016 * SR))), at + k * every * r.range(0.96, 1.04), r.range(0.55, 0.9)); // prettier-ignore
    const shovel = secs(s);
    for (const at of [4.6, 5.9, 11.6, 12.9, 19.2]) {
      const one = noise(r, 0.55, 900, 5200, false);
      for (let i = 0; i < one.length; i++) one[i]! *= arch(i / one.length) ** 1.5 * (0.6 + 0.4 * r.next());
      lay(shovel, one, at, r.range(0.5, 0.9));
    }
    return room(mix([hammer, 1], [shovel, 0.3], [knocks(r, s, 0.5, [110, 420], [0.03, 0.07], 0.15), 0.7], [diesel(r, s, 27), 0.3]), 0.7, 0.35, true); // prettier-ignore
  },
  /** A paddle steamer: a strong puff and a weak one by turns, 1.42 s a round, the blades slapping the water. */
  paddle: (r) => {
    const round = 1.42;
    const s = 8 * round;
    const puffs = secs(s);
    for (let k = 0; k < 8; k++)
      for (const [late, g, long] of [
        [0, 1, 0.075],
        [0.67, 0.42, 0.06],
        [1.02, 0.16, 0.05],
      ] as const) {
        // prettier-ignore
        const one = noise(r, 0.5, 260, 5500, false);
        for (let i = 0; i < one.length; i++) {
          const t = i / SR;
          one[i]! *= Math.min(1, t / 0.045) * Math.exp(-Math.max(0, t - 0.045) / long);
        }
        lay(puffs, one, k * round + late + r.range(-0.012, 0.012), g * r.range(0.85, 1));
      }
    const slap = noise(r, s, 180, 2600);
    const beats = Math.round(12.4 * s) / s;
    for (let i = 0; i < slap.length; i++) slap[i]! *= 0.5 + 0.5 * (0.5 + 0.5 * Math.cos((TAU * beats * i) / SR)) ** 2; // prettier-ignore
    return mix([puffs, 1], [slap, 0.3], [noise(r, s, 40, 260), 0.35]);
  },
  /** Fire: a low flapping roar, and crackling as fine as sand with a few loud snaps. */
  fire: (r) => {
    const s = 13;
    const roar = noise(r, s, 28, 130);
    const flap = noise(r, s, 1, 7);
    for (let i = 0; i < roar.length; i++) roar[i]! *= 0.55 + 0.9 * Math.abs(flap[i]!);
    const crackle = secs(s);
    for (let k = 0; k < s * 190; k++) {
      // (many soft ones, few loud ones)
      const g = Math.min(1, 0.045 / (0.02 + r.next()));
      const o = r.int(0, crackle.length);
      const d = r.range(0.0004, 0.0022) * SR;
      let was = 0;
      for (let i = 0; i < 6 * d; i++) {
        const w = r.next() * 2 - 1;
        crackle[(o + i) % crackle.length]! += g * (w - 0.6 * was) * Math.exp(-i / d);
        was = w;
      }
    }
    return mix([roar, 1], [noise(r, s, 130, 700), 0.12], [noise(r, s, 900, 8000), 0.05], [crackle, 0.42]);
  },
  /** An airliner: a broad roar that flutters in the air, the fan's thin tone and the buzz of its blades in it. */
  jet: (r) => {
    const s = 15;
    const a = noise(r, s, 45, 1500);
    const b = noise(r, s, 1200, 3400);
    const air = noise(r, s, 0.4, 3);
    for (let i = 0; i < a.length; i++) {
      a[i]! *= 0.75 + 0.5 * air[i]!;
      b[i]! *= 0.7 + 0.7 * air[(i + 9000) % a.length]!;
    }
    const buzz = secs(s);
    for (const [hz, g] of [
      [1010, 0.6],
      [1185, 0.45],
      [1340, 0.7],
      [1505, 0.5],
      [2890, 1],
    ] as const) {
      // prettier-ignore
      const f = Math.round(hz * s);
      const [m1, m2] = [r.int(2, 6), r.int(7, 15)];
      const ph = r.range(0, TAU);
      for (let i = 0; i < buzz.length; i++) {
        const u = (TAU * i) / buzz.length;
        buzz[i]! += g * (0.6 + 0.4 * Math.sin(m1 * u + ph)) * Math.sin(f * u + 3 * Math.sin(m1 * u + ph) + 1.4 * Math.sin(m2 * u)); // prettier-ignore
      }
    }
    return mix([a, 1], [b, 0.42], [level(buzz), 0.11]);
  },
} satisfies Record<string, Make>;

/** The steamer's whistle: three pipes at once, with steam in them. */
export const steamhorn: Make = (r) => {
  const s = 2.7;
  const a = secs(s);
  for (const [hz, g] of [
    [401, 1],
    [466, 0.8],
    [531, 1],
  ] as const) {
    // prettier-ignore
    const p = call(r, s, (t) => hz * (1 - 0.06 * Math.exp(-t * 22)), (t) => Math.min(1, 9 * t, 11 * (1 - t)), [1, 0.18, 0.27, 0.09, 0.05], 0.02); // prettier-ignore
    for (let i = 0; i < a.length; i++) a[i]! += g * p[i]!;
  }
  const steam = noise(r, s, 500, 6000, false);
  for (let i = 0; i < a.length; i++) a[i]! += 0.35 * steam[i]! * Math.min(1, i / 1500, (a.length - i) / 4000);
  return room(level(a), 1.3, 0.3, false);
};

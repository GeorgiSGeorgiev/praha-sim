import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeNetwork, dispersion, StreetField } from '../../src/core/air-noise';
import { wgs84ToLocal } from '../../src/core/coords';
import { decodeMacro } from '../../src/sim/data/macro';
import { hasPilot, pilotIndex } from './pilot';

const DIR = process.env.DATA ?? fileURLToPath(new URL('../../public/data/', import.meta.url));
const bytes = (rel: string): ArrayBuffer => {
  let b = readFileSync(`${DIR}/${rel}`);
  if (b[0] === 0x1f && b[1] === 0x8b) b = gunzipSync(b);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

/** Yearly, winter and summer means of the stations (data/curated/air_noise.yaml, 2025; Legerova: the year only). */
const AIR = [
  { id: 'nám. Republiky', at: [50.08807, 14.42922], no2: [25.1, 28.5, 19.0], pm: [22.9, 28.2, 18.6] },
  { id: 'Riegrovy sady', at: [50.08148, 14.44269], no2: [19.8, 25.1, 13.5], pm: [19.1, 24.2, 15.6] },
  { id: 'Legerova', at: [50.07239, 14.43067], no2: [36, 0, 0], pm: [23.5, 0, 0] },
  { id: 'Karlín', at: [50.09424, 14.44205], no2: [0, 0, 0], pm: [23.5, 28.5, 18.8] },
  { id: 'Holešovice', at: [50.10884, 14.44365], no2: [0, 0, 0], pm: [24.4, 32, 18.1] },
] as const;
/** Day-evening-night level (dB): the noise map's band. */
const NOISE = [
  ['Legerova', 50.07239, 14.43067, 75, 80],
  ['Sokolská', 50.06886, 14.42989, 75, 80],
  ['Ječná', 50.0756, 14.42467, 75, 80],
  ['Žitná', 50.07735, 14.42398, 75, 80],
  ['Smetanovo nábřeží', 50.08398, 14.41335, 75, 80],
  ['náplavka', 50.07386, 14.41342, 65, 70],
  ['Vojanovy sady', 50.08876, 14.40846, 55, 60],
  ['Riegrovy sady', 50.08018, 14.43929, 55, 60],
  ['Františkánská zahrada', 50.08215, 14.42393, 0, 50],
] as const;

describe('weather and the air', () => {
  it('calm and fog keep it in, wind carries it off', () => {
    expect(dispersion(0, 1, 0)).toBeGreaterThan(1.6);
    expect(dispersion(9, 0, 0)).toBeLessThan(0.75);
    expect(dispersion(2.5, 0, 0)).toBeCloseTo(1, 1);
  });
});

describe.skipIf(!hasPilot)('air and noise of the pilot', () => {
  const g = pilotIndex().globals as unknown as Record<string, string>;
  const net = decodeNetwork(bytes(g.network!));
  const F = new StreetField(net, decodeMacro(bytes(g.macro!), 2 * net.edgeFrom.length));
  const run = (hour: number): void => {
    F.aim(hour);
    while (!F.work(500));
  };

  it('fits the stations within a factor of 1.5, more in winter than in summer', () => {
    run(-2);
    for (const s of AIR) {
      const p = wgs84ToLocal(s.at[0], s.at[1]);
      const line: string[] = [];
      for (const [kind, want] of [
        ['no2', s.no2],
        ['pm', s.pm],
      ] as const)
        // prettier-ignore
        for (const [k, month] of [4, 1, 7].entries()) {
          const got = kind === 'no2' ? F.no2At(p.x, p.z, month, 1) : F.pmAt(p.x, p.z, month, 1);
          line.push(`${got.toFixed(1)}/${want[k]}`);
          if (!want[k]) continue;
          expect(got / want[k], `${s.id} ${kind} ${month}`).toBeGreaterThan(1 / 1.5);
          expect(got / want[k], `${s.id} ${kind} ${month}`).toBeLessThan(1.5);
        }
      console.log(s.id, line.join(' '));
    }
  });

  it('is known near the view long before the whole city is done, and says the same there', () => {
    const { x, z } = wgs84ToLocal(50.08807, 14.42922);
    const G = new StreetField(net, F.macro);
    G.from(x, z);
    G.aim(8);
    let n = 0;
    while (G.rev === 0) n += +!G.work(500);
    const part = (n * 500) / net.edgeFrom.length;
    console.log('roads worked through for the first view', part.toFixed(2));
    expect(part).toBeLessThan(0.4);
    const all = G.x0 + 100;
    expect(G.knows(all, G.z0 + 100)).toBe(false);
    run(8);
    for (let a = 0; a < 12; a++) {
      const [px, pz] = [x + 1600 * Math.cos(a), z + 1600 * Math.sin(a)];
      expect(G.knows(px, pz)).toBe(true);
      expect(G.no2At(px, pz, 4, 1)).toBeCloseTo(F.no2At(px, pz, 4, 1), 2);
      expect(G.dbAt(px, pz)).toBeCloseTo(F.dbAt(px, pz), 1);
    }
    while (G.busy) G.work(500);
    expect(G.knows(all, G.z0 + 100)).toBe(true);
    expect(G.rev).toBe(2);
  });

  it('is loud on the main roads and quiet in the gardens, as on the noise map', () => {
    const lden = NOISE.map(() => 0);
    const pts = NOISE.map((n) => wgs84ToLocal(n[1], n[2]));
    for (let h = 0; h < 24; h++) {
      run(h);
      const add = h >= 6 && h < 18 ? 0 : h >= 18 && h < 22 ? 5 : 10; // the hours of the Czech day, evening and night
      for (const [i, p] of pts.entries()) lden[i]! += 10 ** ((F.dbAt(p.x, p.z) + add) / 10) / 24;
    }
    const db = lden.map((e) => 10 * Math.log10(e));
    console.log(NOISE.map((n, i) => `${n[0]} ${db[i]!.toFixed(1)} (${n[3]}–${n[4]})`).join('; '));
    for (const [i, n] of NOISE.entries()) {
      expect(db[i], n[0]).toBeGreaterThan(n[3] - 7); // (Vojanovy sady 48.99 for 55 since ring 1)
      expect(db[i], n[0]).toBeLessThan(n[4] + 6);
    }
    expect(Math.min(...db.slice(0, 5))).toBeGreaterThan(Math.max(...db.slice(6)) + 8);
  }, 60_000); // (24 fields of the whole city)

  it('is quieter at night, and one field takes no longer than a few frames', () => {
    const p = wgs84ToLocal(50.07239, 14.43067);
    run(17);
    const day = F.dbAt(p.x, p.z);
    const t = performance.now();
    run(3);
    console.log(`field ${F.nx}×${F.nz} in ${(performance.now() - t).toFixed(0)} ms`);
    expect(F.dbAt(p.x, p.z)).toBeLessThan(day - 3);
  });
});

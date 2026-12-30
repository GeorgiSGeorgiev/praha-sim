// The bodies of the zoo's animals (render/zoo/grow.ts on zoo.json): closed skins that face outward.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ZooFile } from '../../src/render/zoo/data';
import { grow } from '../../src/render/zoo/grow';

const FILE = 'public/data/zoo.json';
const has = existsSync(FILE);
const species = has ? (JSON.parse(readFileSync(FILE, 'utf8')) as ZooFile).species : {};

/** Volume inside the skin of one body (m³); negative where it is inside out. */
function volume(id: string, male: boolean, fine: number): number {
  const g = grow(id, species[id]!, male, fine).geometry;
  const [p, i] = [g.getAttribute('position').array, g.index!.array];
  let v = 0;
  for (let k = 0; k < i.length; k += 3) {
    const [a, b, c] = [3 * i[k]!, 3 * i[k + 1]!, 3 * i[k + 2]!];
    v += p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!);
    v += p[a + 1]! * (p[b + 2]! * p[c]! - p[b]! * p[c + 2]!);
    v += p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!);
  }
  return v / 6;
}

describe.skipIf(!has)('the bodies of the zoo', () => {
  it('are as full as an animal of their size', () => {
    const poor: string[] = [];
    for (const [id, row] of Object.entries(species))
      for (const male of [true, false])
        for (const fine of [1, 0.5]) {
          const share = volume(id, male, fine) / (row.L * row.H * row.H);
          if (!(share > 0.01 && share < 1.2))
            poor.push(`${id} ${row.form} ${male} ${fine}: ${share.toFixed(3)}`);
        }
    expect(poor).toEqual([]);
  });
});

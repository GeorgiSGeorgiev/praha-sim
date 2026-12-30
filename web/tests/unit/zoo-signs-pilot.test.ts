// The board of every enclosure of the built zoo stands clear of walls, fences and houses.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ZooFile } from '../../src/render/zoo/data';
import { obstacles, room, roomOf, signSpots } from '../../src/render/zoo/sign-spot';

const FILE = 'public/data/zoo.json';
const has = existsSync(FILE);

describe.skipIf(!has)('the signs of the zoo', () => {
  it('stand at every enclosure, none inside a wall', () => {
    const zoo = JSON.parse(readFileSync(FILE, 'utf8')) as ZooFile;
    const all = obstacles(zoo);
    const tight: string[] = [];
    signSpots(zoo).forEach((s, i) => {
      const e = zoo.enclosures[i]!;
      if (!s) tight.push(`${e.id}: no sign`);
      else if (roomOf(all, ...s) < 0.15) tight.push(`${e.id}: ${roomOf(all, ...s).toFixed(2)} m`);
    });
    expect(tight).toEqual([]);
  });

  it('and nobody has to stand in a wall to look in', () => {
    const zoo = JSON.parse(readFileSync(FILE, 'utf8')) as ZooFile;
    const all = obstacles(zoo);
    const shut = new Map<string, number>();
    for (const e of zoo.enclosures)
      for (const l of e.look) if (room(all, l[0], l[1]) < 0) shut.set(e.id, (shut.get(e.id) ?? 0) + 1);
    expect([...shut]).toEqual([]);
  });
});

// Vehicles do not cut into walls (user 2026-12-28): the bodies of cars, lorries, buses and trams are laid along every
// lane, turn and line of the pilot, past every house, garden wall, retaining wall and parapet. Skipped without the data.
import { describe, expect, it } from 'vitest';
import { driveAll, wallPlaces } from '../e2e/tools/bodies';
import { hasPilot, pilotBytes } from './pilot';

/** What may be left (docs/m9-todo.md): bodies deeper than 0.5 m in a wall, by the kind of the wall. */
const LEFT = {
  // (with ring 1 on 76 km², 3.3 times the ground of the pilot: 1576, 11, 65, 119, 224, 2026-12-29;
  // with the east alone, 1.7 times: 1138, 5, 47, 122, 146 on the data of the dev PC, 2026-12-29; CI builds from
  // newer map data, a few more. 82 of the parapets are one line's buses on the ramp of Most Barikádníků.)
  house: 1650,
  'garden wall': 14,
  'retaining wall': 72,
  parapet: 135,
  'wall under a road': 240,
} as const;

describe.skipIf(!hasPilot)('nothing drives through a wall', () => {
  it(
    'houses, garden walls, retaining walls and parapets are clear of the lanes',
    { timeout: 120_000 },
    async () => {
      const driven = await driveAll((rel) => Promise.resolve(pilotBytes(rel)));
      const { inWall } = wallPlaces(driven);
      expect(driven.things.filter((t) => t.kind === 'parapet').length).toBeGreaterThan(5000);
      const over: string[] = [];
      for (const [kind, most] of Object.entries(LEFT)) {
        const bad = inWall.filter((t) => t.kind === kind && driven.deep(t) > 0.5);
        if (process.env.SHOW)
          console.log(
            'WALL',
            kind,
            bad.length,
            bad.map((t) => `${t.x.toFixed(0)},${t.z.toFixed(0)}`).join(' '),
          );
        const worst = bad.slice(0, 12).map((t) => `${t.x.toFixed(0)},${t.z.toFixed(0)} ${t.who}`);
        if (bad.length > most) over.push(`${kind} ${bad.length} > ${most}: ${worst.join(' | ')}`);
      }
      expect(over).toEqual([]);
    },
  );
});

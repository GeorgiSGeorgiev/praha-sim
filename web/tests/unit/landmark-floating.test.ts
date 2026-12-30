// No part of a landmark hangs in the air (the Týn Church's upper turrets did, user 2026-12-24, and neither
// the geometry audit nor the see-through test saw it). ONLY=id,id for some; PART=0/4 to run in parts.
import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { Geom } from '../../src/render/landmarks/geom';
import { buildLandmark } from '../../src/render/landmarks/generators';
import type { LandmarkFile } from '../../src/render/landmarks/types';
import { looseParts } from './landmark-floating';
import { standsAt } from './works-feet';
import { hasPilot, pilotRoofs } from './pilot';

const file =
  process.env.LM ??
  new URL('../../public/data/landmarks.json', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');

test.skipIf(!existsSync(file))('no part of a landmark hangs in the air', { timeout: 300_000 }, () => {
  const only = process.env.ONLY?.split(',');
  const [part, of] = (process.env.PART ?? '0/1').split('/').map(Number) as [number, number];
  const bad: string[] = [];
  for (const [i, lm] of (JSON.parse(readFileSync(file, 'utf8')) as LandmarkFile).landmarks.entries()) {
    if (i % of !== part || (only && !only.includes(lm.id))) continue;
    const g = { main: new Geom(), near: new Geom(), far: new Geom() };
    buildLandmark(g, lm);
    // without a `body` the city layer draws the building the fronts and towers stand on
    const whole = lm.parts.some((p) => p.type === 'body');
    const onCity = (x: number, y: number, z: number): boolean =>
      [0, -0.3, 0.3].some((dx) =>
        [0, -0.3, 0.3].some((dz) => pilotRoofs(x + dx, z + dz).some((h) => y < h + 0.2)),
      );
    // pedestals on a bridge stand on the parapet the bridge layer draws, at the deck height of their row
    const deck = lm.parts.flatMap((p) => (p.type === 'parapet' ? (p.statues ?? []) : []));
    const onDeck = (x: number, y: number, z: number): boolean =>
      deck.some((s) => Math.abs(y - s[4]) < 0.5 && Math.hypot(x - s[0], z - s[1]) < 1.6);
    const works = lm.parts.flatMap((p) => (p.works ? [p.works] : []));
    const loose = looseParts(
      [g.main, g.near],
      (x, y, z) =>
        y < lm.ground + 1.5 ||
        onDeck(x, y, z) ||
        standsAt(works, x, y, z) ||
        (!whole && hasPilot && onCity(x, y, z)),
    );
    if (loose.length)
      bad.push(
        `${lm.id}${whole ? '' : ' (no body)'}: ${loose.length} loose, ` +
          loose
            .sort((a, b) => b.gap - a.gap)
            .slice(0, 4)
            .map((q) => `${q.w}x${q.h} m at ${q.x},${q.z} h ${(q.y - lm.ground).toFixed(1)} gap ${q.gap}`)
            .join('; '),
      );
  }
  if (process.env.ROWS) console.log(bad.join('\n'));
  expect(bad.join('\n')).toBe('');
});

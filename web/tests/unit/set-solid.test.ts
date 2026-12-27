// The things of the film sets, looked at from every side as the vehicles are (solid.ts): no hole, nothing one looks
// through, no two panels in the same place (user 2026-12-27).
import { describe, expect, it } from 'vitest';
import { GeoBuilder } from '../../src/render/agents/geo-builder';
import { FILM_PIECES } from '../../src/render/street/film/pieces';
import { SET_PIECES } from '../../src/render/street/set-pieces';
import { lookAt, meshFrom } from './solid';

const ALL = { ...SET_PIECES, ...FILM_PIECES };
/** Things with several looks: each on its own. */
const MASKS: Record<string, number[]> = { sign: [1, 2, 4], puff: [1, 2, 4], advert: [1, 2] };

const cases = Object.keys(ALL).flatMap((n) => (MASKS[n] ?? [0]).map((m): [string, number] => [n, m]));

describe('the things of a film set are solid from every side', () => {
  it.each(cases)('%s %i', { timeout: 60_000 }, (name, mask) => {
    const b = new GeoBuilder();
    ALL[name]!(b);
    const g = b.build(1, 1, 1);
    g.computeBoundingBox();
    const s = g.boundingBox!;
    // (looked at round its middle)
    const at = (a: 'x' | 'y' | 'z'): number => (a === 'y' ? 0 : (s.min[a] + s.max[a]) / 2);
    g.translate(-at('x'), 0, -at('z'));
    const size = { length: s.max.x - s.min.x, height: s.max.y, width: s.max.z - s.min.z };
    const M = meshFrom([g], { length: 1, width: 1, height: 1 }, mask);
    const r = lookAt(M, { ...size, length: Math.max(size.length, size.width, size.height) });
    expect(r.holes).toEqual([]);
    expect(r.close).toEqual([]);
    expect(M.count).toBeLessThan(4000);
  });
});

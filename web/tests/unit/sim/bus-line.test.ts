// Bus lines keep clear of what comes against them (M9 round 1, traffic step 2): of the oncoming tram track, and of
// a car lane that runs against them; a line that is clear already stays where it is.
import { expect, it } from 'vitest';
import { MODE, type TransitData } from '../../../src/sim/data/transit';
import { BusLines } from '../../../src/sim/transit/bus-line';
import { route, timetable } from './tram-yard';

type Line = ReturnType<typeof route>;
const east = (z: number): Line =>
  Array.from({ length: 51 }, (_, i) => [i * 4, z] as [number, number]) as Line;
const west = (z: number): Line => [...east(z)].reverse() as Line;

/** A bus east along z = 0 and a tram on `track`. */
function lines(track: Line): { d: TransitData; bus: number } {
  const d = timetable([
    { line: east(0), at: 0 },
    { line: track, at: 1 },
  ] as Parameters<typeof timetable>[0]);
  d.routeMode = new Uint8Array([MODE.bus, MODE.tram]);
  d.tripRoute = new Uint16Array([0, 1]);
  return { d, bus: 0 };
}
/** The line's z at its vertex k (right of an eastward heading is +z). */
const at = (d: TransitData, k: number): number => d.sz[d.shapeStart[0]! + k]!;

it('a bus moves right of an oncoming track that lies too near', () => {
  const { d } = lines(west(-1.5));
  new BusLines(d).settle(null);
  expect(at(d, 25) + 1.5).toBeGreaterThan(2.7);
});

it('a bus stays put beside a track with room, and on a track of its own way', () => {
  for (const track of [west(-3.2), east(0)]) {
    const { d } = lines(track);
    new BusLines(d).settle(null);
    for (let k = 0; k <= 50; k++) expect(at(d, k)).toBe(0);
  }
});

it('a bus leaves a car lane that runs against it, without a step', () => {
  const { d } = lines(west(-50));
  // (the lane is on the bus's own line between x = 60 and 140)
  new BusLines(d).settle((x, z) => (x > 60 && x < 140 ? -z : NaN));
  expect(at(d, 25)).toBeGreaterThan(2.2);
  expect(at(d, 0)).toBe(0);
  for (let k = 1; k <= 50; k++) expect(Math.abs(at(d, k) - at(d, k - 1))).toBeLessThan(1);
});

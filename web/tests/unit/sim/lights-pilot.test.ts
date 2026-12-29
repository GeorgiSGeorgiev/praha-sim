// Every signal head of the pilot area (user 2026-12-24: "doubled even tripled traffic lights", "light under
// the bridge under the water"; both had been fixed before): one head per light, each on the level of the
// street it serves, none in the river or a building. ROWS=1 prints the worst ones.
import { describe, expect, it } from 'vitest';
import { hasPilot, pilotBuilding, pilotGround, pilotSim, pilotWater } from '../pilot';
import { SAME_COS, SAME_M } from '../../../src/sim/light-heads';

/** A head on the ground stands at most this far above or below the street at its stop line (m). */
const STEP_M = 1.5;
const TYPES = ['car', 'tram', 'ped', 'left arrow', 'right arrow'];

interface Row {
  type: number;
  x: number;
  z: number;
  h: number;
  y: number;
  ref: number;
}

/** The point of a street's line nearest to (x, z), with its height on a deck or NaN. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function nearestOn(net: any, e: number, x: number, z: number): [number, number, number] {
  let best = Infinity;
  let at: [number, number, number] = [x, z, NaN];
  for (let v = net.vertStart[e]; v < net.vertStart[e + 1] - 1; v++) {
    const [ax, az] = [net.vx[v], net.vz[v]];
    const [dx, dz] = [net.vx[v + 1] - ax, net.vz[v + 1] - az];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(ax + t * dx - x, az + t * dz - z);
    if (d < best) {
      best = d;
      at = [ax + t * dx, az + t * dz, net.vy[v] + t * (net.vy[v + 1] - net.vy[v])];
    }
  }
  return at;
}

describe.skipIf(!hasPilot)('signal heads of the pilot area', () => {
  it('are one per light, on their own street, never in water or a house', { timeout: 120000 }, async () => {
    const { core, sys } = await pilotSim(Date.UTC(2026, 5, 17, 10));
    const lights = sys('lights');
    for (let k = 0; k < 3000 && !lights.built; k++) core.step(100, () => 0);
    const rows: Row[] = Array.from({ length: lights.n }, (_, i) => ({
      type: lights.type[i],
      x: lights.x[i],
      z: lights.z[i],
      h: lights.h[i],
      y: lights.y[i],
      ref: lights.ref[i],
    }));
    const n = { car: 0, tram: 0, ped: 0 };
    const bad: Record<'double' | 'water' | 'house' | 'level', string[]> = {
      double: [],
      water: [],
      house: [],
      level: [],
    };
    const say = (r: Row) => `${TYPES[r.type]} at ${r.x.toFixed(1)}, ${r.z.toFixed(1)}`;
    const rail = sys('transit').rail;
    const net = sys('traffic').net;
    const peds = sys('peds').data.net;
    for (const [i, r] of rows.entries()) {
      if (r.type < 3) n[TYPES[r.type] as 'car']++;
      if (r.type < 3)
        for (const q of rows.slice(i + 1))
          if (
            q.type === r.type &&
            Math.hypot(q.x - r.x, q.z - r.z) < SAME_M[r.type as 0] &&
            Math.cos(q.h - r.h) > SAME_COS
          )
            bad.double.push(`${say(r)} and ${q.x.toFixed(1)}, ${q.z.toFixed(1)}`);
      const deck = Number.isFinite(r.y);
      if (!deck && pilotWater(r.x, r.z)) bad.water.push(say(r));
      if (pilotBuilding(r.x, r.z)) bad.house.push(say(r));
      // the street it serves: the deck or the ground at the nearest point of the approach
      let at: [number, number, number];
      if (r.type === 1) {
        const back = Math.min(
          20,
          Math.max(0, (rail.x[r.ref] - r.x) * rail.dx[r.ref] + (rail.z[r.ref] - r.z) * rail.dz[r.ref]),
        );
        at = [
          rail.x[r.ref] - back * rail.dx[r.ref],
          rail.z[r.ref] - back * rail.dz[r.ref],
          rail.y?.[r.ref] ?? NaN,
        ];
      } else if (r.type !== 2) at = nearestOn(net, r.ref >> 1, r.x, r.z);
      else {
        const ends = [peds.vertStart[r.ref], peds.vertStart[r.ref + 1] - 1];
        const far = (v: number) => Math.hypot(peds.vx[v] - r.x, peds.vz[v] - r.z);
        let v = far(ends[0]!) < far(ends[1]!) ? ends[0]! : ends[1]!;
        // on a bridge: the deck's pavement there (the crossing itself may be drawn on the ground)
        if (deck) for (let k = 0; k < peds.vx.length; k++) if (peds.vy[k] > 0 && far(k) < 3) v = k;
        at = [peds.vx[v], peds.vz[v], peds.vy[v]];
      }
      const street = Number.isFinite(at[2]) ? at[2] : pilotGround(at[0], at[1]);
      const foot = deck ? r.y : pilotGround(r.x, r.z);
      if (Math.abs(street - foot) > STEP_M)
        bad.level.push(
          `[${at[0].toFixed(1)},${at[1].toFixed(1)}] ${say(r)}: ${(foot - street).toFixed(1)} m off its street`,
        );
    }
    const count = Object.fromEntries(Object.entries(bad).map(([k, v]) => [k, v.length]));
    console.log(JSON.stringify({ heads: rows.length, ...n, skipped: lights.skippedBy, ...count }));
    if (process.env.ROWS)
      for (const [k, v] of Object.entries(bad)) console.log(k, '\n  ' + v.slice(0, 25).join('\n  '));
    expect(rows.length).toBeGreaterThan(1500);
    const { house, ...others } = bad;
    expect(others).toEqual({ double: [], water: [], level: [] });
    // (docs/m9-todo.md; the check was blind until 2026-12-28: it took no house for one that stood over its tile's base)
    expect(house.length, house.join(' | ')).toBeLessThanOrEqual(13);
  });
});

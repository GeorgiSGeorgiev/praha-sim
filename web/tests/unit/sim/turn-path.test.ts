// The way through a junction is one smooth line, whatever the angle and the lanes (user 2026-12-25, bug 3: cars
// overshot and jumped 6 to 8 m back where two streets run almost on as one another; traffic/path.ts).
import { describe, expect, it } from 'vitest';
import { Junctions } from '../../../src/sim/traffic/junctions';
import { buildLinks } from '../../../src/sim/traffic/links';
import { TurnPath } from '../../../src/sim/traffic/path';
import { doublesBack } from '../../../src/sim/traffic/turns';
import { grid } from './grid';

/**
 * The grid with its inner junctions moved by up to `m` metres, so that streets meet at odd angles, and with one
 * to three lanes by turns, so that lanes shift sideways where two streets run on as one another.
 */
function crooked(m: number) {
  const net = grid(6, 120);
  let seed = 7;
  const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * m;
  for (let n = 0; n < net.nodeX.length; n++) {
    if (net.nodeFlags[n]! & 1) continue;
    net.nodeX[n]! += rnd();
    net.nodeZ[n]! += rnd();
  }
  for (let e = 0; e < net.edgeFrom.length; e++) {
    const [a, b, v] = [net.edgeFrom[e]!, net.edgeTo[e]!, net.vertStart[e]!];
    for (let k = 0; k < 3; k++) {
      net.vx[v + k] = net.nodeX[a]! + ((net.nodeX[b]! - net.nodeX[a]!) * k) / 2;
      net.vz[v + k] = net.nodeZ[a]! + ((net.nodeZ[b]! - net.nodeZ[a]!) * k) / 2;
    }
    net.lanesFwd[e] = 1 + (e % 3);
    net.lanesBwd[e] = 1 + ((e >> 1) % 3);
    net.length[e] = Math.hypot(net.nodeX[b]! - net.nodeX[a]!, net.nodeZ[b]! - net.nodeZ[a]!);
  }
  return net;
}

describe('the way through a junction', () => {
  it.each([0, 1, 4, 15, 25])('goes on without a jump or a step back (junctions moved by up to %i m)', (m) => {
    const net = crooked(m);
    const L = buildLinks(net);
    const T = new TurnPath(net, L, new Junctions(net, L));
    const out = new Float64Array(5);
    let turns = 0;
    let longest = 0;
    let back = 0;
    let bend = 0;
    for (let l = 0; l < L.n; l++) {
      if (!L.valid[l]) continue;
      for (let q = L.outStart[L.to[l]!]!; q < L.outStart[L.to[l]! + 1]!; q++) {
        const n = L.outList[q]!;
        if (n === (l ^ 1) || doublesBack(net, l, n)) continue;
        for (let lane = 0; lane < L.lanes[l]!; lane++) {
          turns++;
          const len = L.length[l]!;
          const into = T.laneInto(l, n, lane);
          let px = NaN;
          let pz = NaN;
          let ph = NaN;
          for (let d = -25; d < 25; d += 0.1) {
            if (d < 0) T.point(l, len + d, T.laneLat(l, lane, len + d), lane, 0, 0, -1, n, out);
            else T.point(n, d, T.laneLat(n, into, d), into, T.laneLat(l, lane, len), 0, l, -1, out);
            const [x, z, h] = [out[0]!, out[2]!, out[3]!];
            if (!Number.isNaN(px)) {
              longest = Math.max(longest, Math.hypot(x - px, z - pz));
              back = Math.max(back, -((x - px) * Math.cos(ph) + (z - pz) * Math.sin(ph)));
              bend = Math.max(bend, Math.abs(Math.atan2(Math.sin(h - ph), Math.cos(h - ph))));
            }
            [px, pz, ph] = [x, z, h];
          }
        }
      }
    }
    expect(turns).toBeGreaterThan(100);
    // (steps of 0.1 m along the streets)
    expect(longest).toBeLessThan(0.3);
    expect(back).toBeLessThan(0.001);
    expect(bend).toBeLessThan(0.3);
  });
});

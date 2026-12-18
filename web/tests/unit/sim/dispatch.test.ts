import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { buildLinks } from '../../../src/sim/traffic/links';
import { Dispatch, SERVICE } from '../../../src/sim/emergency/dispatch';

describe('dispatch by travel time (M6 part 3)', () => {
  // the test grid with a "river" between z = 1000 and z = 1250, crossed only at x = 0
  const net = grid(8, 250);
  const L = buildLinks(net);
  for (let l = 0; l < L.n; l++) {
    const a = L.from[l]!;
    const b = L.to[l]!;
    const za = net.nodeZ[a]!;
    const zb = net.nodeZ[b]!;
    if (Math.min(za, zb) === 1000 && Math.max(za, zb) === 1250 && net.nodeX[a]! > 0) L.valid[l] = 0;
  }
  const linkOf = (ax: number, az: number, bx: number, bz: number) => {
    for (let l = 0; l < L.n; l++) {
      const f = L.from[l]!;
      const t = L.to[l]!;
      if (net.nodeX[f] === ax && net.nodeZ[f] === az && net.nodeX[t] === bx && net.nodeZ[t] === bz) return l;
    }
    return -1;
  };
  const scene = linkOf(1000, 1250, 1250, 1250);

  it('sends the unit from across the river only when it is quicker, not because it is nearer', () => {
    const D = new Dispatch(net, L);
    D.setPosts(
      SERVICE.fire,
      [
        { x: 1010, z: 1000, name: 'near, across the river' },
        { x: 1010, z: 1750, name: 'farther, this bank' },
      ],
      1,
    );
    const p = D.pick(SERVICE.fire, scene, 100, 0, true, 600)!;
    expect(p.name).toBe('farther, this bank');
    expect(D.travel).toBeLessThan(60);
    // that unit is busy now: the next call gets the other one, the long way round
    const q = D.pick(SERVICE.fire, scene, 100, 10, true, 600)!;
    expect(q.name).toBe('near, across the river');
    expect(D.travel).toBeGreaterThan(100);
    // none left
    expect(D.pick(SERVICE.fire, scene, 100, 20, true, 600)).toBeNull();
    // free again once back
    expect(D.pick(SERVICE.fire, scene, 100, 5000, true, 600)).not.toBeNull();
  });

  it('a post off the network adds its distance at a detour', () => {
    const D = new Dispatch(net, L);
    D.setPosts(SERVICE.ambulance, [{ x: 1125, z: 3000 }], 2);
    const p = D.pick(SERVICE.ambulance, scene, 100, 0, true, 600)!;
    expect(D.onNetwork(p)).toBe(false);
    expect(p.off).toBeGreaterThan(900);
    expect(D.travel).toBeGreaterThan(100);
  });
});

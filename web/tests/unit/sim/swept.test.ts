// Signal poles stand off the bodies that pass (M6b): the swept paths of turns at a signalled junction.
import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { TrafficSystem } from '../../../src/sim/traffic';
import { SWEPT_CAR, SweptPaths } from '../../../src/sim/swept';
import { createWorld } from '../../../src/sim/world';

describe('swept paths', () => {
  it('cover the lanes at a signalled junction, not the pavement away from it', () => {
    const net = grid(4, 250);
    const w = createWorld(1, { vehicles: 0, peds: 0 }, {}, 400);
    const traffic = new TrafficSystem();
    void traffic.init(w, 0);
    traffic.setNetwork(net, 0);
    w.tick++;
    w.dt = 0.1;
    traffic.tick(w, 0.1);
    const swept = new SweptPaths(w.signals!);
    while (!swept.build(500, null, traffic.links!, traffic.path!, net.nodeX, net.nodeZ));
    expect(swept.size).toBeGreaterThan(0);
    // the junction's middle is driven over; a point 12 m off both streets is not
    expect(swept.hit(500, 500, 0.3, SWEPT_CAR)).toBe(true);
    expect(swept.hit(512, 512, 0.3)).toBe(false);
    // away from any controller nothing is laid
    expect(swept.hit(250, 250, 0.3)).toBe(false);
  });
});

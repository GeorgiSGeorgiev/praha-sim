// U-turns are rare (user 2026-12-22): only cars on a wide two-way street may turn round at a closure,
// and nobody takes a street that doubles back while another way goes on.
import { describe, expect, it } from 'vitest';
import { EDGE_TRAM } from '../../../src/sim/data/network';
import { ClosedLinks } from '../../../src/sim/traffic/closed';
import { buildLinks } from '../../../src/sim/traffic/links';
import { doublesBack } from '../../../src/sim/traffic/turns';
import { grid } from './grid';

describe('U-turns', () => {
  const net = grid(4, 250);
  const L = buildLinks(net);
  const wide = net.edgeCls.indexOf(3); // four lanes
  const narrow = net.edgeCls.indexOf(7); // two

  it('only by cars on a wide street without tram tracks', () => {
    const C = new ClosedLinks(net, L, 10);
    expect(C.mayTurn(2 * wide, 4.5)).toBe(true);
    expect(C.mayTurn(2 * wide, 12)).toBe(false);
    expect(C.mayTurn(2 * narrow, 4.5)).toBe(false);
    net.edgeFlags[wide] = EDGE_TRAM;
    expect(C.mayTurn(2 * wide, 4.5)).toBe(false);
    net.edgeFlags[wide] = 0;
  });

  it('never by taking the reverse link, while a right-angle turn is a turn', () => {
    const l = 2 * wide;
    expect(doublesBack(net, l, l ^ 1)).toBe(true);
    for (let k = L.outStart[L.to[l]!]!; k < L.outStart[L.to[l]! + 1]!; k++) {
      const m = L.outList[k]!;
      if (m !== (l ^ 1)) expect(doublesBack(net, l, m)).toBe(false);
    }
  });
});

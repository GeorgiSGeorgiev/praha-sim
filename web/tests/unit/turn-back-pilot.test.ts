// Who drives into a junction comes out of it on the other side: hardly anybody turns back in it or goes round and
// round (M9 round 1: half of those from the west turned by 145 degrees at Na Příkopě, and the junction locked).
import { describe, expect, it } from 'vitest';
import { doublesBack, Mind } from '../../src/sim/traffic/turns';
import { hasPilot, pilotSim } from './pilot';

/* eslint-disable @typescript-eslint/no-explicit-any */
const DRIVERS = 40;
const MOST_LINKS = 14;

describe.skipIf(!hasPilot)('ways through the junctions of the city', () => {
  it('hardly anybody turns back in one or circles in it', async () => {
    const { sys } = await pilotSim(Date.UTC(2026, 5, 17, 10), { vehicles: 10, peds: 0, parked: 0 });
    const tr: any = sys('traffic');
    const { net, links: L, junctionData: J, window: win } = tr;
    const passing: Uint8Array = win.M.passing;
    const mind = new Mind();
    let trips = 0;
    let back = 0;
    const bad: string[] = [];
    for (let e = 0; e < L.n; e++) {
      if (!L.valid[e] || !J.entry(e) || passing[e] || tr.demand.turnWeight(e, 10) <= 0) continue;
      let turned = 0;
      let gone = 0;
      for (let id = 1; id <= DRIVERS; id++) {
        let l = e;
        let k = 0;
        do l = win.chooseNext(mind.at(id, l), l, 10, 0, false, l === e ? -1 : e, null);
        while (l >= 0 && passing[l] && ++k < MOST_LINKS);
        if (l < 0) continue;
        gone++;
        if (k >= MOST_LINKS || l === (e ^ 1) || doublesBack(net, e, l)) turned++;
      }
      const flow = tr.demand.turnWeight(e, 10);
      if (gone) {
        trips += flow;
        back += (flow * turned) / gone;
      }
      // (all of them: a street that only leads back)
      const n = L.to[e]!;
      if (flow > 100 && turned > DRIVERS / 4 && turned < gone - 1)
        bad.push(`${e} ${turned}/${gone} (${net.nodeX[n].toFixed(0)}, ${net.nodeZ[n].toFixed(0)})`);
    }
    // (it was 8.9 %, and is 2.9 %: most of it where there is no other way)
    expect(back / trips).toBeLessThan(0.04);
    expect(bad).toEqual([]);
  }, 60_000);
});

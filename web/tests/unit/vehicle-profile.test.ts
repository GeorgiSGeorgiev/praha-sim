// The card of a vehicle (M9 part 3): the way it tells is the way it drives; delays, people inside, who sits in it.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { box, pickVehicle } from '../../src/render/agents/pick-vehicle';
import { KIND } from '../../src/sim/kinds';
import { FLAG_LEAVING } from '../../src/sim/protocol';
import { idDice } from '../../src/sim/mood/occupants';
import { peopleInside, roomOf, timeAt } from '../../src/sim/transit/profile';
import { distAt } from '../../src/sim/transit/timetable';
import type { VehicleInfo } from '../../src/ui/VehicleCard';
import { hasPilot, pilotSim } from './pilot';

describe('vehicle card', () => {
  it('finds the box a ray enters', () => {
    expect(box([-10, 0, 0], [1, 0, 0], [2, 1, 1])).toBe(8);
    expect(box([-10, 3, 0], [1, 0, 0], [2, 1, 1])).toBeNull();
    const sim = {
      n: 2,
      id: [7, 8],
      kind: [KIND.car, KIND.bus],
      flags: [0, 0],
      presence: [1, 1],
      pos: [0, 0, 0, 0, 0, 0, 20, Math.PI / 2],
    };
    const ray = new THREE.Ray(new THREE.Vector3(0, 1, -30), new THREE.Vector3(0, 0, 1));
    expect(pickVehicle(sim as never, () => 0, ray, false)?.id).toBe(7); // the car stands before the bus
    ray.origin.x = 30;
    expect(pickVehicle(sim as never, () => 0, ray, false)).toBeNull();
  });

  it('draws evenly from ids', () => {
    let sum = 0;
    for (let i = 1; i <= 4000; i++) sum += idDice(i, 1);
    expect(sum / 4000).toBeGreaterThan(0.47);
    expect(sum / 4000).toBeLessThan(0.53);
  });

  it('never has more people inside than fit, and more at the peak than at night', () => {
    const room = roomOf(KIND.tram) * 3;
    for (let trip = 0; trip < 300; trip++)
      for (let h = 0; h < 24; h += 0.5) {
        const n = peopleInside(room, h, false, trip, 0.5);
        expect(n).toBeGreaterThanOrEqual(0);
        expect(n).toBeLessThanOrEqual(room);
      }
    expect(peopleInside(room, 7.5, false, 3, 0.5)).toBeGreaterThan(3 * peopleInside(room, 3, false, 3, 0.5));
  });
});

describe.skipIf(!hasPilot)('vehicle card on the pilot data', () => {
  it('tells the way each car then drives, and what the others do', { timeout: 120000 }, async () => {
    const { core, sys, w } = await pilotSim(Date.UTC(2026, 5, 17, 6, 30), {
      vehicles: 700,
      peds: 300,
      parked: 700,
    });
    const r = 500;
    const view = { poly: [-r, -r, r, -r, r, r, -r, r], camX: 0, camZ: 0, camY: 300, draw: 900 };
    await core.handle({ t: 'jump', view });
    const run = (n: number): void => {
      for (let k = 0; k < n; k++) core.step(100, () => 0);
    };
    run(300);
    const ask = async (id: number): Promise<VehicleInfo | null> =>
      ((await core.handle({ t: 'query', id: 1, what: `vehicle:${id}` })) as unknown as [{ result: VehicleInfo | null }])[0].result; // prettier-ignore
    const A = w.agents;
    // every vehicle has a card
    const seen = new Map<string, number>();
    let named = 0;
    for (let s = 0; s < A.capacity; s++) {
      const k = A.kind[s]!;
      if (
        !A.id[s] ||
        !(k <= 4 || (k >= 10 && k <= 16) || (k >= 41 && k <= 58) || (k >= 70 && k < 84) || k > 94)
      )
        continue;
      if (!k || A.flags[s]! & FLAG_LEAVING) continue;
      const v = await ask(A.id[s]!);
      expect(v, `kind ${k}`).not.toBeNull();
      const what = v!.type === 'road' ? v!.doing : 'line';
      seen.set(what, (seen.get(what) ?? 0) + 1);
      if (v!.type === 'road') {
        if (v!.doing === 'parked') expect(v!.who).toEqual([]);
        else if (v!.who[0]?.name) named++;
      } else {
        expect(v!.people).toBeLessThanOrEqual(v!.room);
        expect(v!.late).toBeLessThan(1200);
      }
    }
    console.log('cards', JSON.stringify([...seen]), 'with a named driver', named);
    expect(seen.get('parked')).toBeGreaterThan(50);
    expect(seen.get('line')).toBeGreaterThan(5);
    expect(named).toBeGreaterThan(50);
    // where a car says it goes is where it is found later
    const V = sys('traffic').veh;
    const told = new Map<number, number[]>();
    for (let i = 0; i < V.n && told.size < 150; i++) {
      if (!V.alive[i] || V.far[i]) continue;
      const id = A.id[V.slot[i]]!;
      const v = await ask(id);
      if (v?.type === 'road' && v.goal && v.metres > 300) told.set(id, v.way);
      // (a height that was no number made the drawn way vanish)
      if (v && 'way' in v) expect(v.way.every(Number.isFinite), `${id}`).toBe(true);
    }
    run(300);
    let [on, moved] = [0, 0];
    for (const [id, way] of told) {
      const s = A.id.indexOf(id);
      if (s < 0) continue;
      const [x, z] = [A.pos[s * 4]!, A.pos[s * 4 + 2]!];
      if (Math.hypot(x - way[0]!, z - way[2]!) < 60) continue;
      moved++;
      let best = Infinity;
      for (let q = 0; q < way.length; q += 3) best = Math.min(best, Math.hypot(way[q]! - x, way[q + 2]! - z));
      if (best < 12) on++;
    }
    console.log('told', told.size, 'moved on', moved, 'on the way told', on);
    expect(moved).toBeGreaterThan(20);
    expect(on / moved).toBeGreaterThan(0.93);
  });

  it('reads the timetable backwards', { timeout: 60000 }, async () => {
    const { sys } = await pilotSim(Date.UTC(2026, 5, 17, 10), { vehicles: 10, peds: 0, parked: 0 });
    const d = sys('transit').data;
    for (let f = 0; f < 200; f++) {
      const end = d.arr[d.profStart[f + 1] - 1];
      for (let q = 0.1; q < 1; q += 0.2) {
        const s = distAt(d, f, end * q);
        expect(Math.abs(distAt(d, f, timeAt(d, f, s)) - s)).toBeLessThan(1);
      }
    }
  });
});

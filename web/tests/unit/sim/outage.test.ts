// A power outage (M6 Part 6): the signals in the district go dark and the junction runs on the
// priority rules (traffic keeps crossing it), a police officer is sent to it and directs it once there
// (no street is closed), trams are held out of the district, and the power comes back after its time.
import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { OutageSystem } from '../../../src/sim/events/outage';
import { CLOSE_TRAM, REASON } from '../../../src/sim/closures';
import { EVENT, FLAG_SOURCE } from '../../../src/sim/protocol';
import { TrafficSystem } from '../../../src/sim/traffic';
import { POWER_DARK, POWER_OFFICER, POWER_ON } from '../../../src/sim/traffic/signals';
import { SERVICE } from '../../../src/sim/emergency/dispatch';
import { createWorld } from '../../../src/sim/world';

describe('a power outage', () => {
  it.each([2, 5])(
    'darkens the signals, sends an officer, holds trams, and ends (seed %i)',
    (seed) => {
      const net = grid(8, 250);
      const w = createWorld(seed, { vehicles: 250, peds: 0 }, {}, 1200);
      const traffic = new TrafficSystem();
      void traffic.init(w, 0);
      traffic.setNetwork(net, 250);
      w.window.set({
        poly: [600, 600, 1400, 600, 1400, 1400, 600, 1400],
        camX: 1000,
        camZ: 1000,
        camY: 300,
        draw: 900,
      });
      w.time = Date.UTC(2026, 11, 2, 12, 0);
      w.speed = 1;
      const out = new OutageSystem();
      const step = (dt: number) => {
        w.tick++;
        w.dt = dt;
        w.time += dt * 1000;
        traffic.tick(w, dt);
        out.tick(w);
        w.agents.endTick(FLAG_SOURCE);
      };
      for (let k = 0; k < 200; k++) step(0.5);
      const R = traffic.response!;
      R.accidents.rate.fill(0);
      R.scenes.dispatch.setPosts(SERVICE.police, [{ x: 0, z: 1000, name: '' }], 2);
      const sig = w.signals!;
      expect(sig.ctrlList.length).toBe(1);
      const c = sig.ctrlList[0]!;
      const L = traffic.links!;
      // links into the signalled centre node
      const into: number[] = [];
      for (let l = 0; l < L.n; l++) if (L.valid[l] && sig.group[l] !== 255) into.push(l);
      expect(into.length).toBeGreaterThan(0);

      out.onCommand(w, { t: 'outage', x: 1000, z: 1000, r: 300, durationS: 1200 });
      expect(sig.power[c]).toBe(POWER_DARK);
      for (const l of into) expect(sig.on(L, l)).toBe(false);
      expect(w.closures.list.some((k) => k.reason === REASON.outage && k.modes === CLOSE_TRAM)).toBe(true);
      expect(w.events.list().some((e) => e.kind === EVENT.outage)).toBe(true);
      expect(w.calls.list.length).toBe(1);

      // the junction keeps working on the priority rules: cars pass through the centre node
      const V = traffic.veh!;
      const passed = new Set<number>();
      let officerAt = -1;
      for (let k = 0; k < 1200; k++) {
        step(0.5);
        for (let i = 0; i < V.n; i++) {
          if (!V.alive[i]) continue;
          const l = V.link[i]!;
          if (L.from[l] === L.to[into[0]!] && V.s[i]! > 5) passed.add(V.slot[i]!);
        }
        if (officerAt < 0 && sig.power[c] === POWER_OFFICER) officerAt = k;
      }
      expect(passed.size).toBeGreaterThan(5);
      expect(officerAt).toBeGreaterThan(0);
      // the officer closed nothing
      expect(w.closures.list.some((k) => k.reason === REASON.fire)).toBe(false);
      for (const l of into) expect(sig.on(L, l)).toBe(true);

      // 1200 game s after the start the power is back (600 s stepped so far)
      for (let k = 0; k < 1300; k++) step(0.5);
      expect(sig.power[c]).toBe(POWER_ON);
      expect(sig.unpowered).toBe(0);
      expect(w.closures.list.some((k) => k.reason === REASON.outage)).toBe(false);
      expect(w.events.list().some((e) => e.kind === EVENT.outage)).toBe(false);
      for (let k = 0; k < 400; k++) step(0.5);
      expect(w.calls.list.length).toBe(0);
      expect(out.stats().restored).toBe(1);
    },
    60_000,
  );
});

import { describe, expect, it } from 'vitest';
import { ACT, inTake, newTake, shootAt, type Spot } from '../../src/core/film-take';
import { type StreetEventDef, streetEvents, type StreetEventsFile } from '../../src/core/street-events';
import { GeoBuilder } from '../../src/render/agents/geo-builder';
import { CARRIED } from '../../src/render/street/carried';
import { COSTUMES } from '../../src/render/street/costumes';
import { filmDress, LOOK_NAMES } from '../../src/render/street/film/dress';
import { MOODS } from '../../src/render/street/film/mood';
import { UNDRAWN } from '../../src/render/street/film/ballerina';
import { FILM_PIECES } from '../../src/render/street/film/pieces';
import { HEX, HOLD } from '../../src/render/street/looks';
import { OWN } from '../../src/render/street/parade-pieces';
import { SET_PIECES } from '../../src/render/street/set-pieces';
import { RiverScript } from '../../src/sim/events/river-run';
import { hasPilot, pilotBuilding, pilotGlobal, pilotWater } from './pilot';

const PIECES = { ...COSTUMES, ...CARRIED, ...OWN, ...SET_PIECES, ...FILM_PIECES };
/** Cars the kit draws from the vehicles (render/street/kit.ts). */
const CARS = ['suv', 'saloon', 'sportRed', 'mini', 'muscle', 'liftback', 'british', 'truck', 'van', 'bus'];
const CUES = ['shot', 'blast', 'splash', 'burst', 'gleam', 'jet', 'window', 'throw', 'boom'];

describe('what the actors of the films wear', () => {
  it.each(LOOK_NAMES)('%s: made of things that exist, held as they are made for', (name) => {
    for (let i = 0; i < 40; i++) {
      const d = filmDress(name, i);
      expect(HEX[d.top]).toBeDefined();
      expect(HEX[d.legs]).toBeDefined();
      for (const [n, c] of d.worn) {
        expect(PIECES[n], n).toBeDefined();
        expect(HEX[c]).toBeDefined();
      }
      if (d.worn.some(([n]) => n === 'lightbrella')) expect(d.hold).not.toBe(HOLD.none);
    }
  });
});

const films = (): StreetEventDef[] =>
  streetEvents(pilotGlobal<StreetEventsFile>('cityEvents')!).filter((d) => d.kind === 'film');

describe.skipIf(!hasPilot)('the scenes of the film sets', () => {
  it('each is a scene of its own, with everything it needs drawn and told in both languages', () => {
    const all = films();
    expect(all.length).toBeGreaterThanOrEqual(16);
    expect(new Set(all.map((d) => d.scene!.key)).size).toBe(all.length);
    for (const d of all) {
      const s = d.scene!;
      expect(MOODS[s.key], s.key).toBeDefined();
      expect(s.beats!.length, d.id).toBeGreaterThan(0);
      for (const b of [...s.beats!, ...(s.facts ?? []), s.title!]) expect(b.en && b.cs, d.id).toBeTruthy();
      const names = [...d.things!.map((q) => q[0]), ...s.movers!.map((m) => m.name)];
      for (const [, a, b] of s.swaps!) names.push(...[a, b].filter((q): q is string => !!q));
      for (const n of names) expect(n in PIECES || CARS.includes(n), `${d.id}: ${n}`).toBe(true);
      for (const a of s.acts!) {
        expect(LOOK_NAMES, `${d.id}: ${a.look}`).toContain(a.look);
        expect(a.card).toBeLessThan(d.cards!.length);
        for (const p of a.steps) expect(Object.values(ACT)).toContain(p[4]);
      }
      for (const c of s.cues!) expect(CUES).toContain(c[1]);
      expect(s.director, `${d.id}: a director`).toBeTruthy();
      expect(d.cards![s.director!.card]!.job!.en).toMatch(/^director/);
    }
  });

  it('nobody jumps, over many takes', () => {
    const p: Spot = { x: 0, y: 0, z: 0, h: 0, act: 0, since: 0, way: 0, speed: 0 };
    for (const d of films())
      for (const a of d.scene!.acts!) {
        if (a.gone) continue;
        let [x, z] = [NaN, NaN];
        for (let t = 0; t < 240; t += 0.1) {
          inTake(a.steps, shootAt(d, t, newTake()), 1.6, p);
          if (!Number.isNaN(x))
            expect(Math.hypot(p.x - x, p.z - z), `${d.id} ${a.look} ${t}`).toBeLessThan(0.9);
          [x, z] = [p.x, p.z];
        }
      }
  });

  it('those who carry things and the actors keep out of the houses', () => {
    for (const d of films()) {
      if (d.y !== undefined) continue;
      for (const a of d.scene!.acts!)
        for (const s of a.steps) if ((s[5] ?? 0) >= 0) expect(pilotBuilding(s[1], s[2]), d.id).toBe(false);
      for (const [x0, z0, x1, z1] of d.scene!.walks!)
        for (let u = 0; u <= 1; u += 0.1)
          expect(pilotBuilding(x0 + (x1 - x0) * u, z0 + (z1 - z0) * u), d.id).toBe(false);
    }
  });

  it('the race on the embankment: cars on dry land, the boat on the water, no jump', () => {
    const d = streetEvents(pilotGlobal<StreetEventsFile>('cityEvents')!).find((e) => e.open)!;
    const s = new RiverScript(d.track!, d.river!);
    expect(s.time).toBeGreaterThan(20);
    expect(s.time).toBeLessThan(60);
    expect(s.roof).toBeLessThan(s.cable);
    expect(s.cable).toBeLessThan(s.time - 5);
    const p = { x: 0, z: 0, h: 0 };
    let last: number[] = [];
    for (let t = 0; t <= s.time; t += 0.1) {
      const now: number[] = [];
      for (const k of [0, 1]) {
        s.pose(k, t, p);
        expect(pilotWater(p.x, p.z), `car ${k} at ${t.toFixed(1)}`).toBe(false);
        now.push(p.x, p.z);
      }
      s.boat(t, p);
      expect(pilotWater(p.x, p.z), `boat at ${t.toFixed(1)}`).toBe(true);
      now.push(p.x, p.z);
      for (let k = 0; k < last.length; k += 2)
        expect(Math.hypot(now[k]! - last[k]!, now[k + 1]! - last[k + 1]!)).toBeLessThan(3);
      last = now;
    }
  });
});

describe('the signs of the sets', () => {
  it('have every letter drawn', () => {
    for (const draw of Object.values(FILM_PIECES)) draw(new GeoBuilder());
    expect([...UNDRAWN]).toEqual([]);
  });
});

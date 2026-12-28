import { describe, expect, it } from 'vitest';
import { bake } from '../../src/core/acting/bake';
import { faults } from '../../src/core/acting/check';
import { ACT, inTake, newTake, shootAt, type Spot, spotAt } from '../../src/core/film-take';
import { type StreetEventDef, streetEvents, type StreetEventsFile } from '../../src/core/street-events';
import { CARRIED } from '../../src/render/street/carried';
import { COSTUMES } from '../../src/render/street/costumes';
import { ARMS } from '../../src/render/street/film/arms';
import { filmDress, LOOK_NAMES } from '../../src/render/street/film/dress';
import { MOODS } from '../../src/render/street/film/mood';
import { FILM_PIECES } from '../../src/render/street/film/pieces';
import { HEX, HOLD } from '../../src/render/street/looks';
import { OWN } from '../../src/render/street/parade-pieces';
import { SET_PIECES } from '../../src/render/street/set-pieces';
import { RiverScript } from '../../src/sim/events/river-run';
import { hasPilot, pilotBuilding, pilotGlobal, pilotWater } from './pilot';

const PIECES: Record<string, unknown> = {
  ...COSTUMES,
  ...CARRIED,
  ...OWN,
  ...SET_PIECES,
  ...FILM_PIECES,
  ...ARMS,
};
/** Cars the kit draws from the vehicles (render/street/kit.ts). */
const CARS = [
  'suv',
  'coupe',
  'police',
  'saloon',
  'sportRed',
  'mini',
  'muscle',
  'liftback',
  'british',
  'truck',
  'van',
  'bus',
];
const CUES = ['blast', 'splash', 'gleam', 'smoke', 'fire', 'steam', 'surge'];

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
      for (const c of s.cues!) expect(CUES, d.id).toContain(c[1]);
      for (const a of s.acts!)
        for (const [, , what] of a.items ?? []) expect(PIECES[what], what).toBeDefined();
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
    // (some go in or out at a door: no farther than its porch)
    const inside = (x: number, z: number): boolean => {
      for (let k = 0; k < 16; k++)
        if (!pilotBuilding(x + 3 * Math.cos((k * Math.PI) / 8), z + 3 * Math.sin((k * Math.PI) / 8)))
          return false;
      return pilotBuilding(x, z);
    };
    for (const d of films()) {
      if (d.y !== undefined) continue;
      for (const a of d.scene!.acts!)
        for (const s of a.steps)
          if ((s[5] ?? 0) >= 0) expect(inside(s[1], s[2]), `${d.id} ${s[1]},${s[2]}`).toBe(false);
      for (const [x0, z0, x1, z1] of d.scene!.walks!)
        for (let u = 0; u <= 1; u += 0.1)
          expect(pilotBuilding(x0 + (x1 - x0) * u, z0 + (z1 - z0) * u), d.id).toBe(false);
    }
  });

  it('soles stand still on the ground, blows land, nobody passes through another', () => {
    const p: Spot = { x: 0, y: 0, z: 0, h: 0, act: 0, since: 0, way: 0, speed: 0 };
    for (const d of films()) {
      const s = d.scene!;
      if (!s.acts!.length) continue;
      const sizes = s.acts!.map(() => ({ wide: 1, high: 1, hold: 0 as const }));
      const rail = s.rails?.length ? (): number => s.rails![0]![4] : null;
      const b = bake(s, sizes, () => 0, rail);
      const acting = (i: number): boolean => s.acts![i]!.steps.length > 1;
      // (a real staircase is under those whose steps have a height of their own)
      const high = s.acts!.map((a) => a.steps.some((q) => Math.abs(q[5] ?? 0) > 0.3));
      const bad = faults(b, sizes, () => 0, (i, t) => spotAt(s.acts![i]!.steps, t, p).act) // prettier-ignore
        // (who sits in a car is carried by it)
        .filter((q) => !(s.acts![q.who]!.inside && q.t < s.acts![q.who]!.inside![1]))
        .filter((q) => acting(q.who) && !(high[q.who] && (q.what === 'floats' || q.what === 'sinks')));
      expect(bad, d.id).toEqual([]);
      expect(b.blows.length, `${d.id}: every blow is played`).toBe(
        (s.fights ?? []).filter((f) => f[2] >= 0).length,
      );
    }
  });

  it('who shoots aims at somebody or something, and has the time to', () => {
    const p: Spot = { x: 0, y: 0, z: 0, h: 0, act: 0, since: 0, way: 0, speed: 0 };
    for (const d of films())
      for (const [t, from, to, x, z] of d.scene!.shots ?? []) {
        const a = d.scene!.acts![from]!;
        // (or out of the door of a car that is pushed along)
        expect([ACT.aim, ACT.skid], `${d.id}: ${a.look} at ${t}`).toContain(spotAt(a.steps, t, p).act);
        const [px, pz] = [p.x, p.z];
        if (to >= 0) spotAt(d.scene!.acts![to]!.steps, t, p);
        const far = to >= 0 ? Math.hypot(p.x - px, p.z - pz) : Math.hypot(x - px, z - pz);
        expect(far, `${d.id} at ${t}`).toBeGreaterThan(1);
        expect(far, `${d.id} at ${t}`).toBeLessThan(25);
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

// The weather's effects on people and traffic: the factors in code are the curated ones, weather goes from
// mild to bad without a step, and on the pilot data the switch measurably changes speeds, crowds and riders.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { KIND_ROW, WEATHER_KINDS, type Air, type Stores } from '../../../src/core/weather-climate';
import { SPOT } from '../../../src/sim/data/peds';
import { ARCH } from '../../../src/sim/peds/archetypes';
import { IDM } from '../../../src/sim/traffic/idm';
import {
  CALM,
  EFFECT,
  factorsOf,
  SimWeather,
  SURFACE,
  surfaceOf,
  type WeatherFactors,
} from '../../../src/sim/weather-effects';
import { hasPilot, pilotSim } from '../pilot';

const sky = (k: (typeof WEATHER_KINDS)[number]): Air & Stores => {
  const row = KIND_ROW[k];
  return { ...row, temp: row.temp ? row.temp[1] : 15 };
};
const of = (k: (typeof WEATHER_KINDS)[number]): WeatherFactors => factorsOf(sky(k), { ...CALM });

afterEach(() => new SimWeather().set(sky('clear')));

describe('weather effects', () => {
  it('use the curated factors', () => {
    const yaml = readFileSync(
      fileURLToPath(new URL('../../../../data/curated/weather.yaml', import.meta.url)),
      'utf8',
    );
    const named: Record<string, keyof WeatherFactors> = {
      free_flow_speed: 'speed',
      headway: 'headway',
      friction: 'friction',
      pedestrians: 'peds',
      cyclists: 'cyclists',
      tourists: 'tourists',
      outdoor_seating: 'seating',
      walking_speed: 'walk',
      umbrella_share: 'umbrella',
      modal_shift_to_pt: 'transit',
    };
    for (const [kind, row] of Object.entries(EFFECT)) {
      const rec = yaml.split(/^- id: /m).find((r) => r.includes(`\n  kind: ${kind}\n`));
      expect(rec, kind).toBeDefined();
      for (const [key, ours] of Object.entries(named)) {
        const m = new RegExp(`^    ${key}: \\{ value: ([\\d.]+)`, 'm').exec(rec!);
        expect(Number(m?.[1]), `${kind} ${key}`).toBe(row[ours]);
      }
    }
    expect(EFFECT.heat_30c.shade).toBe(Number(/shade_seeking: \{ value: ([\d.]+)/.exec(yaml)?.[1]));
  });

  it('are nothing on a clear or cloudy day and strongest on ice', () => {
    expect(of('clear')).toEqual(CALM);
    expect(of('cloudy')).toEqual(CALM);
    expect(of('ice').speed).toBeLessThan(of('snow').speed);
    expect(of('snow').speed).toBeLessThan(of('rain').speed);
    expect(of('storm').peds).toBeLessThan(of('rain').peds);
    expect(WEATHER_KINDS.map((k) => surfaceOf(sky(k)))).toEqual(
      WEATHER_KINDS.map((k) =>
        k === 'snow' || k === 'ice' ? SURFACE.icy : k === 'rain' || k === 'storm' ? SURFACE.wet : SURFACE.dry,
      ),
    );
  });

  it('come and go without a step', () => {
    const a = sky('clear');
    const b = sky('storm');
    let was = factorsOf(a, { ...CALM });
    for (let t = 0; t <= 1; t += 0.01) {
      const m = Object.fromEntries(
        Object.keys(a).map((k) => [k, a[k as 'rain'] + (b[k as 'rain'] - a[k as 'rain']) * t]),
      ) as unknown as Air & Stores;
      const f = factorsOf(m, { ...CALM });
      for (const k of Object.keys(f) as (keyof WeatherFactors)[])
        expect(Math.abs(f[k] - was[k]), `${k} at ${t}`).toBeLessThan(0.2);
      was = f;
    }
  });

  it('sets how drivers follow and brake, and gives it back', () => {
    const w = new SimWeather();
    w.set(sky('clear'));
    const dry = { ...IDM };
    w.set(sky('ice'));
    expect(IDM.speed).toBeCloseTo(0.6);
    expect(IDM.T).toBeCloseTo(dry.T * 1.45);
    expect(IDM.b).toBeLessThan(dry.b);
    w.set(sky('clear'));
    expect(IDM).toEqual(dry);
  });
});

/** Two minutes round Old Town Square on a Wednesday at 14:00 in one weather: what an onlooker would count. */
async function afternoon(kind: 'clear' | 'storm' | 'snow' | 'heat', month: number) {
  const { core, sys, w } = await pilotSim(Date.UTC(2026, month, 17, 13), {
    vehicles: 900,
    peds: 1500,
    parked: 0,
  });
  await core.handle({ t: 'weather', sky: sky(kind) });
  const r = 420;
  const view = { poly: [-r, -r, r, -r, r, r, -r, r], camX: 0, camZ: 0, camY: 300, draw: 900 };
  await core.handle({ t: 'jump', view });
  const speeds: number[] = [];
  const n = { stops: 0, parks: 0, people: 0, bikes: 0, staying: 0, looks: 0 };
  for (let k = 0; k < 1200; k++) {
    if (k % 20 === 0) await core.handle({ t: 'window', view });
    core.step(100, () => 0);
    if (k < 600 || k % 20) continue;
    n.looks++;
    const V = sys('traffic').veh;
    for (let i = 0; i < V.n; i++) if (V.alive[i] && V.v[i] > 1) speeds.push(V.v[i] * 3.6);
    const P = sys('peds').P;
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) continue;
      if (P.arch[i] === ARCH.cyclist) n.bikes++;
      else n.people++;
      const to = P.goalSpot[i] >= 0 ? sys('peds').data.spotKind[P.goalSpot[i]] : 0;
      if (to === SPOT.stop) n.stops++;
      if (to === SPOT.park) n.parks++;
      // (whoever waits for a tram does not linger)
      if (P.timer[i] > 0 && to !== SPOT.stop) n.staying++;
    }
  }
  speeds.sort((a, b) => a - b);
  return {
    /** What those drive who are not held up (the mean hid it: with fewer people about they stop less often). */
    kmh: speeds[Math.floor(speeds.length * 0.8)]!,
    people: n.people / n.looks,
    /** Of a hundred people: on the way to a stop, or to (or in) a park. */
    stops: (100 * n.stops) / n.people,
    parks: (100 * n.parks) / n.people,
    bikes: n.bikes / n.looks,
    staying: n.staying / n.looks,
    surface: w.weather.surface,
  };
}

describe.skipIf(!hasPilot)('the same afternoon on the pilot data', () => {
  for (const [bad, month, speed, people] of [
    ['storm', 5, 0.97, 0.8],
    ['snow', 0, 0.85, 0.85],
  ] as const)
    it(`${bad}: slower traffic, fewer people, fewer who stop`, { timeout: 120000 }, async () => {
      const fine = await afternoon('clear', month);
      const now = await afternoon(bad, month);
      console.log(bad, JSON.stringify({ fine, now }));
      expect(now.surface).toBe(bad === 'storm' ? SURFACE.wet : SURFACE.icy);
      expect(now.kmh / fine.kmh).toBeLessThan(speed);
      expect(now.people / fine.people).toBeLessThan(people);
      expect(now.bikes).toBeLessThanOrEqual(fine.bikes);
      expect(now.staying).toBeLessThan(0.75 * fine.staying);
      expect(now.stops).toBeGreaterThan(fine.stops * 2);
    });
  it('heat: more people seek a park', { timeout: 120000 }, async () => {
    const fine = await afternoon('clear', 6);
    const now = await afternoon('heat', 6);
    console.log('heat', JSON.stringify({ fine, now }));
    expect(now.parks).toBeGreaterThan(1.3 * fine.parks);
    expect(now.people).toBeLessThan(fine.people);
  });
});

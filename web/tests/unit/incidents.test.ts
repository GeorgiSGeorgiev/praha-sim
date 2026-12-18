import { describe as suite, expect, it } from 'vitest';
import { describe, duration, fill, timeLeft } from '../../src/ui/incidents/describe';
import { EVENT, FIRE_ITEM, STAGE, type SimEvent } from '../../src/sim/protocol';

const row = (o: Partial<SimEvent>): SimEvent => ({
  id: 1,
  kind: EVENT.fire,
  x: 0,
  z: 0,
  stage: STAGE.reported,
  level: 0,
  units: 4,
  onSite: 0,
  age: 0,
  items: [],
  ...o,
});

/** A fire's building item: id, heat, smoke, height, x, z, damaged, footprint, units, repair, people. */
const building = (x: number, burning: boolean, height = 20, repair = -1) => [
  7,
  0.5,
  0.5,
  height,
  x,
  0,
  burning ? 0 : 1,
  200,
  0,
  repair,
  4,
];

suite('incident cards', () => {
  it('says how a fire stands in plain words, with units, spread and the end', () => {
    const reported = describe(row({ items: building(10, true) }));
    expect(reported.stage.key).toBe('incident.fire.reported');
    expect(reported.state).toBe('active');
    const spreading = describe(
      row({
        stage: STAGE.onSite,
        onSite: 3,
        level: 0.8,
        items: [...building(10, true), ...building(30, true, 40)],
      }),
    );
    expect(spreading.stage).toEqual({ key: 'incident.fire.spreading', vars: { n: 2, on: 3, units: 4 } });
    expect(spreading.state).toBe('dealt');
    // the marker sits above the tallest building, the view follows the burning ones
    expect(spreading.lift).toBe(50);
    expect(spreading.x).toBe(20);
    const calmer = describe(row({ stage: STAGE.onSite, onSite: 4, level: 0.2, items: building(10, true) }));
    expect(calmer.progress).toBeGreaterThan(spreading.progress);
    const out = describe(row({ stage: STAGE.over, items: [...building(10, false), ...building(30, false)] }));
    expect(out.stage).toEqual({ key: 'incident.fire.out', vars: { n: 2 } });
    expect(out.progress).toBe(1);
    expect(out.state).toBe('over');
    expect(FIRE_ITEM).toBe(11);
    const fixing = describe(row({ stage: STAGE.over, items: building(10, false, 20, 0.4) }));
    expect(fixing.stage).toEqual({ key: 'incident.fire.repair', vars: { n: 1, pct: '40 %' } });
  });

  it('marks estimated numbers (people evacuated)', () => {
    const v = describe(row({ people: 12, evacuated: 5, items: building(0, true) }));
    expect(v.numbers.find((n) => n.key === 'incident.n.evacuated')).toEqual({
      key: 'incident.n.evacuated',
      value: '5/12',
      estimate: true,
    });
  });

  it('a flood is red with water on the streets and shows the barriers as progress', () => {
    const dry = describe(row({ kind: EVENT.flood, items: [2720, 0.5, 0, 0, 0, 0] }));
    expect(dry.stage).toEqual({ key: 'incident.flood.dry', vars: { q: 2720 } });
    expect(dry.state).toBe('dealt');
    expect(dry.progress).toBe(0.5);
    const wet = describe(row({ kind: EVENT.flood, items: [4020, 1, 1, 31, 12, 3] }));
    expect(wet.stage).toEqual({ key: 'incident.flood.wet', vars: { roads: 31, walks: 12 } });
    expect(wet.state).toBe('active');
    expect(wet.progress).toBe(1);
  });

  it('countdown kinds run against the longest time left seen', () => {
    const e = row({ kind: EVENT.waterMain, stage: STAGE.onSite, items: [4, 1800] });
    expect(timeLeft(e)).toBe(1800);
    expect(describe(e, 3600).progress).toBeCloseTo(0.5);
    expect(describe(e).progress).toBe(0);
    const outage = row({
      kind: EVENT.outage,
      stage: STAGE.onSite,
      units: 3,
      onSite: 2,
      items: [300, 9, 600],
    });
    expect(describe(outage, 1200).stage).toEqual({
      key: 'incident.outage.directed',
      vars: { n: 9, on: 2, units: 3, left: '10 min' },
    });
  });

  it('formats game durations and fills placeholders', () => {
    expect(duration(25 * 60)).toBe('25 min');
    expect(duration(125 * 60)).toBe('2 h 05 min');
    expect(fill('{n} of {units}', { n: 2, units: 4 })).toBe('2 of 4');
    expect(fill('{missing}', {})).toBe('{missing}');
  });
});

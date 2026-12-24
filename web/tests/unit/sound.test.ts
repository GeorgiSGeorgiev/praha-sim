import { describe, expect, it } from 'vitest';
import { Emitters, MAX_VOICES, type Ear, type SoundWorld } from '../../src/audio/emitters';
import { ringsBetween, RINGERS, type Ring } from '../../src/core/bells';
import { announcement, spoken } from '../../src/ui/ride';
import { KIND } from '../../src/sim/kinds';
import { FLAG_PARKED, FLAG_UNDERGROUND } from '../../src/sim/protocol';

type Agent = [kind: number, x: number, z: number, flags?: number];
function world(list: Agent[]): SoundWorld {
  const n = list.length;
  const agents = {
    n,
    id: new Uint32Array(list.map((_, i) => i + 1)),
    kind: new Uint8Array(list.map((a) => a[0])),
    flags: new Uint8Array(list.map((a) => a[3] ?? 0)),
    pos: new Float32Array(list.flatMap((a) => [a[1], 0, a[2], 0])),
    presence: new Float32Array(n).fill(1),
  };
  return { agents, boats: [], flocks: [], weirs: [], river: null, fairs: [], fires: [], works: [], air: [], ground: () => 0, rain: 0, wind: 0, day: true }; // prettier-ignore
}
const ear: Ear = { x: 0, y: 5, z: 0, over: 5 };
/** Looks twice, the agents `v` m/s farther on the second time. */
function hear(w: SoundWorld, v = 8, e = ear) {
  const E = new Emitters();
  E.look(w, e, 0.1);
  for (let i = 0; i < w.agents.n; i++) w.agents.pos[4 * i]! += v * 0.1;
  return E.look(w, e, 0.1);
}

describe('no sound without its source', () => {
  it('an empty street is silent', () => {
    expect(hear(world([]))).toHaveLength(0);
  });
  it('a tram sounds where it is, and not when parked, underground or out of earshot', () => {
    const [t] = hear(world([[KIND.tramHead, 20, 0]]));
    expect(t).toMatchObject({ sound: 'tram', z: 0 });
    expect(t!.x).toBeCloseTo(20.8, 1);
    expect(hear(world([[KIND.tramHead, 20, 0, FLAG_UNDERGROUND]]))).toHaveLength(0);
    expect(hear(world([[KIND.car, 20, 0, FLAG_PARKED]]))).toHaveLength(0);
    expect(hear(world([[KIND.tramHead, 3000, 0]]))).toHaveLength(0);
  });
  it('traffic lights and dark heads make no sound', () => {
    expect(hear(world([[KIND.sigCarRed, 5, 0], [KIND.sigPedGreen, 5, 3], [KIND.sigLeftRed, 4, 0]]), 0)).toHaveLength(0); // prettier-ignore
  });
  it('the horn of a fire engine sounds on the way, not at the scene', () => {
    expect(hear(world([[KIND.fireEngine, 20, 0]])).map((e) => e.sound)).toContain('siren');
    expect(hear(world([[KIND.fireEngine, 20, 0]]), 0).map((e) => e.sound)).not.toContain('siren');
  });
  it('people are heard from three on, in the middle of where they stand', () => {
    const at = (n: number): Agent[] => Array.from({ length: n }, (_, i) => [KIND.ped, 2 + i, 3]);
    expect(hear(world(at(2)), 0)).toHaveLength(0);
    const [c] = hear(world(at(5)), 0);
    expect(c).toMatchObject({ sound: 'few', x: 4, z: 3 });
  });
  it('never more voices than the limit, the loudest first', () => {
    const w = world(
      Array.from({ length: 200 }, (_, i): Agent => [i % 3 ? KIND.car : KIND.bus, i * 2, i % 40]),
    );
    const list = hear({ ...w, rain: 5, wind: 10 });
    expect(list.length).toBeLessThanOrEqual(MAX_VOICES);
    for (let i = 1; i < list.length; i++) expect(list[i]!.heard).toBeLessThanOrEqual(list[i - 1]!.heard);
  });
});

describe('bells by the clock of the city', () => {
  const rings = (from: string, to: string): string[] => {
    const out: Ring[] = [];
    ringsBetween(Date.parse(from), Date.parse(to), out);
    return out.map((r) => r.who.id);
  };
  it('noon on a weekday, a Sunday and Christmas Day', () => {
    const tue = rings('2026-12-22T11:59:00+01:00', '2026-12-22T12:01:00+01:00');
    expect(tue).toContain('tyn');
    expect(tue).toContain('orloj');
    expect(tue).not.toContain('st-vitus');
    expect(rings('2026-12-20T11:59:00+01:00', '2026-12-20T12:01:00+01:00')).toContain('st-vitus');
    expect(rings('2026-12-25T11:59:00+01:00', '2026-12-25T12:06:00+01:00')).toContain('st-vitus');
  });
  it('the Astronomical Clock from 9 to 23, the sirens on the first Wednesday, nothing after a jump', () => {
    expect(rings('2026-12-22T22:59:00+01:00', '2026-12-22T23:01:00+01:00')).toContain('orloj');
    expect(rings('2026-12-22T03:59:00+01:00', '2026-12-22T04:01:00+01:00')).toEqual([]);
    expect(rings('2027-01-06T11:59:00+01:00', '2027-01-06T12:01:00+01:00')).toContain('sirens');
    expect(rings('2027-01-13T11:59:00+01:00', '2027-01-13T12:01:00+01:00')).not.toContain('sirens');
    expect(rings('2026-12-22T08:00:00+01:00', '2026-12-22T12:00:00+01:00')).toEqual([]);
  });
  it('St Nicholas in the Old Town has no bell in the data, so none rings', () => {
    expect(RINGERS.some((r) => Math.hypot(r.x + 93, r.z + 45) < 40)).toBe(false);
  });
});

describe('announcements on board', () => {
  it('say the next stop, and that it is the last', () => {
    expect(announcement('Malostranská', false)).toBe('Příští zastávka: Malostranská.');
    expect(announcement('Bílá Hora', true)).toContain('Konečná');
    expect(spoken('Karlovo nám. (Moráň)')).toBe('Karlovo náměstí');
  });
});

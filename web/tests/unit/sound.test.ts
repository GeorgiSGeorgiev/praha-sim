import { describe, expect, it } from 'vitest';
import { squeal } from '../../src/audio/emit-traffic';
import { Emitters, MAX_VOICES } from '../../src/audio/emitters';
import { nowhere, type Ear, type SoundWorld } from '../../src/audio/scene';
import { oneOf, VARIANTS } from '../../src/audio/bird-calls';
import { make, SR } from '../../src/audio/synth';
import { ringsBetween, RINGERS, type Ring } from '../../src/core/bells';
import { announcement, human, phrases, spoken } from '../../src/ui/ride';
import { KIND } from '../../src/sim/kinds';
import { FLAG_DRAPE, FLAG_PARKED, FLAG_UNDERGROUND } from '../../src/sim/protocol';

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
  return nowhere(agents);
}
const ear: Ear = { x: 0, y: 5, z: 0, over: 5 };
/** Looks twice, the agents `v` m/s farther on the second time; without the faint hum of the city beyond. */
const hear = (w: SoundWorld, v = 8, e = ear) => hearAll(w, v, e).filter((x) => x.sound !== 'city');
function hearAll(w: SoundWorld, v = 8, e = ear) {
  const E = new Emitters();
  E.look(w, e, 0.1);
  for (let i = 0; i < w.agents.n; i++) w.agents.pos[4 * i]! += v * 0.1;
  return E.look(w, e, 0.1);
}

describe('no sound without its source', () => {
  it('an empty street is silent', () => {
    expect(hear(world([]))).toHaveLength(0);
  });
  it('a quiet street hears the city beyond only faintly, less at night', () => {
    const hum = (hour: number, over = 5): number => {
      const [e] = hearAll({ ...world([[KIND.ped, 900, 0]]), hour }, 0, { ...ear, y: over, over });
      expect(e!.sound).toBe('city');
      return e!.heard;
    };
    expect(hum(12)).toBeLessThan(0.04);
    expect(hum(3)).toBeLessThan(0.5 * hum(12));
    expect(hum(12, 300)).toBeGreaterThan(3 * hum(12));
  });
  it('a tram sounds where it is, and not when parked, underground or out of earshot', () => {
    const [t] = hear(world([[KIND.tramHead, 20, 0]]));
    expect(t).toMatchObject({ sound: 'tram', z: 0 });
    expect(t!.x).toBeCloseTo(20.8, 1);
    expect(hear(world([[KIND.tramHead, 20, 0, FLAG_UNDERGROUND]]))).toHaveLength(0);
    expect(hear(world([[KIND.car, 20, 0, FLAG_PARKED]]))).toHaveLength(0);
    expect(hear(world([[KIND.tramHead, 3000, 0]]))).toHaveLength(0);
  });
  it('what drives on a street 190 m above the sea is as loud as at sea level (its height is given over the street)', () => {
    for (const kind of [KIND.tramT3, KIND.car, KIND.bus, KIND.police]) {
      const low = hear(world([[kind, 20, 0]]));
      const w = { ...world([[kind, 20, 0, FLAG_DRAPE]]), ground: () => 190 };
      const high = hear(w, 8, { ...ear, y: 195 });
      expect(high.map((e) => e.sound)).toEqual(low.map((e) => e.sound));
      high.forEach((e, i) => expect(e.heard).toBeCloseTo(low[i]!.heard, 3));
    }
  });
  it('the metro rumbles inside Nusle Bridge, not from its tunnels', () => {
    const [m, ...more] = hear(world([[KIND.metroC, 20, 0]]), 14);
    expect(m).toMatchObject({ sound: 'train' });
    expect(m!.rate).toBeLessThan(0.65); // (duller than a train in the open)
    expect(more).toHaveLength(0);
    expect(hear(world([[KIND.metroC, 20, 0, FLAG_UNDERGROUND]]), 14)).toHaveLength(0);
  });
  it('traffic lights and dark heads make no sound', () => {
    expect(hear(world([[KIND.sigCarRed, 5, 0], [KIND.sigPedGreen, 5, 3], [KIND.sigLeftRed, 4, 0]]), 0)).toHaveLength(0); // prettier-ignore
  });
  it('wheels squeal in a tight curve only, less in the rain', () => {
    expect(squeal(1 / 200, 6, 0)).toBe(0);
    expect(squeal(1 / 20, 6, 0)).toBeGreaterThan(0.9);
    expect(squeal(1 / 20, 0, 0)).toBe(0);
    expect(squeal(1 / 20, 6, 2)).toBeLessThan(0.3);
    const round = (r: number): string[] => {
      const w = world([[KIND.tramHead, 20, 0]]);
      const E = new Emitters();
      for (let t = 0; t < 30; t++) {
        const a = (0.6 * t) / r;
        w.agents.pos.set([20 + r * Math.sin(a), 0, r * (1 - Math.cos(a)), a]);
        E.look(w, ear, 0.1);
      }
      return E.out.map((e) => e.sound);
    };
    expect(round(20)).toContain('squeal');
    expect(round(300)).not.toContain('squeal');
  });
  it('the brushes of a sweeper sound while it sweeps', () => {
    expect(hear(world([[KIND.sweeper, 10, 0]]), 3).map((e) => e.sound)).toContain('brush');
    expect(hear(world([[KIND.sweeper, 10, 0]]), 0).map((e) => e.sound)).not.toContain('brush');
  });
  it('a rescue vehicle sounds its siren with blue lights on only, not on the way home', () => {
    const names = (kind: number, blue: number[]): string =>
      hear({ ...world([[kind, 20, 0]]), blue })
        .map((e) => e.sound)
        .join();
    for (const kind of [KIND.fireEngine, KIND.ladder, KIND.ambulance, KIND.police]) {
      expect(names(kind, [1])).toMatch(/siren/);
      expect(names(kind, [])).not.toMatch(/siren/);
      expect(names(kind, [7])).not.toMatch(/siren/); // another one
    }
  });
  it('a siren keeps its tune from beginning to end, though the lights are told of late or not at all for a moment', () => {
    for (const kind of [KIND.fireEngine, KIND.ambulance, KIND.police]) {
      const w = world([[kind, -150, 6]]);
      const E = new Emitters();
      const heard: string[] = [];
      const pitch: number[] = [];
      for (let k = 0; k < 600; k++) {
        // (it moves by the steps of the simulation, and those do not fit the looks)
        w.agents.pos[0]! += k % 3 === 0 ? 0 : 0.75;
        const e = E.look({ ...w, blue: k % 40 < 35 ? [1] : [] }, ear, 0.1).find((x) => x.key === 's1');
        heard.push(e?.sound ?? '');
        if (e) pitch.push(e.rate);
      }
      expect(new Set(heard).size).toBe(1);
      expect(heard[0]).toMatch(/^siren/);
      for (let k = 1; k < pitch.length; k++)
        expect(Math.abs(pitch[k]! / pitch[k - 1]! - 1)).toBeLessThan(0.03); // (Doppler as it passes)
    }
  });
  it('the tone of a tram that rolls evenly stays where it is', () => {
    const w = world([[KIND.tramT3, -40, 6]]);
    const E = new Emitters();
    const rate: number[] = [];
    for (let k = 0; k < 120; k++) {
      w.agents.pos[0]! += k % 3 === 0 ? 0 : 1.2;
      const e = E.look(w, ear, 0.1).find((x) => x.sound === 'whine');
      if (e && k > 40) rate.push(e.rate);
    }
    expect(Math.max(...rate) / Math.min(...rate)).toBeLessThan(1.12);
  });
  it('a burning house is heard down the street, and the water that puts it out', () => {
    const w = { ...world([]), fires: [{ id: 1, x: 80, z: 0, heat: 0.4 }], jets: [{ id: 0, x: 60, y: 2, z: 6, tx: 80, tz: 0, on: 1 }] }; // prettier-ignore
    const list = hear(w, 0);
    expect(list.find((e) => e.sound === 'fire')!.heard).toBeGreaterThan(0.1);
    expect(list.find((e) => e.sound === 'waterjet')!.heard).toBeGreaterThan(0.06);
  });
  it('a tram closes its doors once, with the warning of its type, shortly before it leaves', () => {
    const closes = (kind: number, secs: (t: number) => number): string[] => {
      const w = world([[kind, 12, 0]]);
      const E = new Emitters();
      const heard: string[] = [];
      for (let t = 0; t < 12; t += 0.1) {
        E.look({ ...w, leaving: secs(t) > 0 ? [1, secs(t)] : [] }, ear, 0.1);
        heard.push(...E.shots.map((s) => s.sound).filter((n) => n.startsWith('close')));
      }
      return heard;
    };
    expect(closes(KIND.tramT3, (t) => 10 - t)).toEqual(['closet3']);
    expect(closes(KIND.tramHead, (t) => 10 - t)).toEqual(['close15']);
    expect(closes(KIND.trainHead, (t) => 10 - t)).toEqual(['closetrain']);
    expect(closes(KIND.tramT3, () => 0)).toEqual([]);
    expect(closes(KIND.tramT3, () => 8)).toEqual([]);
  });
  it('the motors climb with the speed and sing louder while they pull', () => {
    const w = world([[KIND.tramT3, -30, 4]]);
    const E = new Emitters();
    const at: { rate: number; gain: number }[] = [];
    for (let t = 0, v = 0; t < 14; t += 0.1) {
      v = Math.min(10, v + 0.12);
      w.agents.pos[0]! += v * 0.1;
      const e = E.look(w, ear, 0.1).find((x) => x.sound === 'whine');
      if (e) at.push({ rate: e.rate, gain: e.gain });
    }
    expect(at[30]!.rate).toBeGreaterThan(1.8 * at[8]!.rate);
    expect(at[70]!.gain).toBeGreaterThan(1.7 * at.at(-1)!.gain); // (then it rolls)
  });
  it('ten trams at a busy stop do not ring one after another', () => {
    const w = world(Array.from({ length: 10 }, (_, i): Agent => [KIND.tramT3, -100 + 20 * i, 6]));
    const E = new Emitters();
    let bells = 0;
    for (let t = 0; t < 120; t += 0.1) {
      for (let i = 0; i < 10; i++) w.agents.pos[4 * i]! += (t % 24 < 12 ? 6 : -6) * 0.1;
      E.look(w, ear, 0.1);
      bells += E.shots.filter((s) => s.sound.startsWith('trambell')).length;
    }
    expect(bells).toBeGreaterThan(1);
    expect(bells).toBeLessThanOrEqual(6);
  });
  it('from a bridge the river is a far rush, at the bank it gurgles', () => {
    const w = { ...world([]), river: new Float32Array([0, 0, 0]) };
    const names = (y: number) => hear(w, 0, { x: 5, y, z: 0, over: 1.7 }).map((e) => e.sound);
    expect(names(2)).toEqual(['river']);
    expect(names(12)).toEqual(['bigriver']);
  });
  it('an airliner sings as it comes and roars as it goes', () => {
    const gains = (vx: number) => {
      const w = { ...world([]), air: [{ id: 'a', sound: 'jet' as const, x: -600, y: 300, z: 0, power: 1 }] };
      const E = new Emitters();
      E.look(w, ear, 0.1);
      const out = E.look({ ...w, air: [{ ...w.air[0]!, x: -600 + 0.1 * vx }] }, ear, 0.1);
      return (n: string) => out.find((e) => e.sound === n)!;
    };
    const [comes, goes] = [gains(75), gains(-75)];
    expect(comes('jetfan').gain).toBeGreaterThan(1.5 * comes('jet').gain);
    expect(goes('jet').gain).toBeGreaterThan(2 * goes('jetfan').gain);
    expect(comes('jetfan').rate).toBeGreaterThan(1.3 * goes('jetfan').rate);
  });
  it('Christmas has its own tune, Easter another', () => {
    const tunes = (kind: string) =>
      hear({ ...world([]), fairs: [{ id: 'f', kind, x: 3, z: 3, busy: 1 }] }, 0).map((e) => e.sound);
    expect(tunes('xmas')).toContain('jingle');
    expect(tunes('easter')).toContain('musicbox');
  });
  it('a siren is higher as it comes and lower as it goes', () => {
    const rate = (x: number): number =>
      hear({ ...world([[KIND.police, x, 0]]), blue: [1] }, 20).find((e) => e.key === 's1')!.rate;
    expect(rate(-60) / rate(60)).toBeGreaterThan(1.06);
  });
  it('people murmur softly at a market and in a crowd, and not at all when it is turned off', () => {
    const crowd = world(Array.from({ length: 60 }, (_, i): Agent => [KIND.ped, i % 8, 3 + (i >> 3)]));
    const few = world(Array.from({ length: 6 }, (_, i): Agent => [KIND.ped, 2 + i, 3]));
    const look = (w: SoundWorld) => {
      const E = new Emitters();
      for (let t = 0; t < 100; t++) E.look(w, ear, 0.1);
      return E.out.filter((e) => e.sound !== 'city');
    };
    expect(look(few)).toHaveLength(0);
    const market = { ...world([]), fairs: [{ id: 'm', kind: 'market', x: 3, z: 3, busy: 1 }] };
    for (const w of [crowd, market]) {
      const list = look(w);
      expect(list).toHaveLength(1);
      // (louder than it was: wanted by the user on 2026-12-27)
      expect(list[0]!.heard).toBeLessThanOrEqual(0.2);
      expect(look({ ...w, murmur: false })).toHaveLength(0);
    }
  });
  it('people spread over a whole square murmur too, more softly than close ones, and hardly from high above', () => {
    const at = (gap: number, over = 1.7): number => {
      const w = world(Array.from({ length: 80 }, (_, i): Agent => [KIND.ped, ((i % 9) - 4) * gap, ((i / 9) | 0) * gap - 4 * gap])); // prettier-ignore
      const E = new Emitters();
      for (let t = 0; t < 100; t++) E.look(w, { x: 0, y: over, z: 0, over }, 0.1);
      return E.out.find((e) => e.sound === 'crowd')?.heard ?? 0;
    };
    expect(at(11)).toBeGreaterThan(0.07);
    expect(at(11)).toBeLessThan(at(3));
    expect(at(11, 80)).toBeLessThan(0.3 * at(11));
  });
  it('a sound over ground that is not loaded yet waits, and the others go on', () => {
    const w = {
      ...world([[KIND.tramT3, 20, 0]]),
      fires: [{ id: 1, x: 5, z: 5, heat: 1 }],
      works: [{ id: 2, x: 5, z: 9 }],
      ground: () => NaN,
    };
    expect(hear(w).map((e) => e.key)).toEqual(['v1', 'w1']); // the wheels and the motors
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

/** Loudness of each `s` seconds. */
function loudness(a: Float32Array, s: number): number[] {
  const n = Math.round(s * SR);
  const out: number[] = [];
  for (let i = 0; i + n <= a.length; i += n) {
    let e = 0;
    for (let k = i; k < i + n; k++) e += a[k]! * a[k]!;
    out.push(Math.sqrt(e / n));
  }
  return out;
}

describe('how things sound', () => {
  it.each(['river', 'weir'] as const)('the %s runs evenly: it does not come and go like surf', (name) => {
    const L = loudness(make(name), 1);
    expect(Math.max(...L) / Math.min(...L)).toBeLessThan(1.7);
  });
  it('a bird has several calls, none of them one steady tone', () => {
    for (const b of ['gull', 'duck', 'pigeon', 'rook', 'jackdaw', 'swift'] as const) {
      const calls = [0, 0.3, 0.6, 0.9].map((u) => oneOf(b, u));
      expect(new Set(calls).size).toBe(VARIANTS);
      for (const c of calls) {
        const a = make(c);
        expect(a.length / SR).toBeLessThan(4);
        expect(Math.abs(a[a.length - 1]!)).toBeLessThan(0.02); // no click at the end
        // the time from one rise through zero to the next is never the same for long, as in a beep
        const T: number[] = [];
        let last = 0;
        for (let i = 1; i < a.length; i++)
          if (a[i - 1]! < 0 && a[i]! >= 0 && Math.abs(a[i]! - a[i - 1]!) > 0.01) {
            const at = i - a[i]! / (a[i]! - a[i - 1]!);
            T.push(at - last);
            last = at;
          }
        T.sort((p, q) => p - q);
        const spread = (T[Math.floor(T.length * 0.8)]! - T[Math.floor(T.length * 0.2)]!) / T[T.length >> 1]!;
        expect(spread, c).toBeGreaterThan(0.04);
      }
    }
  });
});

describe('weather', () => {
  it('rain and wind stay as loud while the camera races along', () => {
    const w = { ...world([]), rain: 4, wind: 9 };
    const at = (x: number) => new Emitters().look(w, { ...ear, x }, 0.1);
    expect(at(0).map((e) => e.sound)).toEqual(expect.arrayContaining(['rain', 'drizzle', 'wind']));
    expect(at(5000).map((e) => e.heard)).toEqual(at(0).map((e) => e.heard));
    expect(at(0).every((e) => e.round)).toBe(true); // no place in the scene to fall behind
  });
  it('heavier rain is louder', () => {
    const loud = (rain: number) => new Emitters().look({ ...world([]), rain }, ear, 0.1).reduce((s, e) => s + e.heard, 0); // prettier-ignore
    expect(loud(0)).toBe(0);
    expect(loud(12)).toBeGreaterThan(1.3 * loud(0.6));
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
  it('each hour of the day one or two of the towers strike, never all of them', () => {
    for (let h = 7; h <= 20; h++) {
      const out: Ring[] = [];
      ringsBetween(Date.UTC(2027, 0, 12, h - 1, 0) - 60_000, Date.UTC(2027, 0, 12, h - 1, 0) + 60_000, out);
      const n = out.filter((r) => r.strike).length;
      if (h === 12 || h === 18) expect(n).toBe(0);
      else expect(n === 1 || n === 2, `${h}: ${n}`).toBe(true);
    }
  });
  it('St Nicholas in the Old Town has no bell in the data, so none rings', () => {
    expect(RINGERS.some((r) => Math.hypot(r.x + 93, r.z + 45) < 40)).toBe(false);
  });
});

describe('announcements on board', () => {
  it('rests before the name and keeps names with points whole', () => {
    const p = phrases(announcement('I. P. Pavlova', true), false);
    expect(p.map((u) => u.text)).toEqual(['Příští zastávka,', 'I. P. Pavlova.', 'Konečná.']);
    expect(p[1]!.rate).toBeLessThan(p[0]!.rate);
    expect(phrases(announcement('Anděl', false), true)).toHaveLength(1);
  });
  it('takes the most human voice', () => {
    const old = { name: 'Microsoft Jakub', localService: true };
    expect(human({ name: 'Microsoft Vlasta Online (Natural)', localService: false })).toBeGreaterThan(
      human(old),
    );
  });
  it('say the next stop, and that it is the last', () => {
    expect(announcement('Malostranská', false)).toBe('Příští zastávka: Malostranská.');
    expect(announcement('Bílá Hora', true)).toContain('Konečná');
    expect(spoken('Karlovo nám. (Moráň)')).toBe('Karlovo náměstí');
  });
});

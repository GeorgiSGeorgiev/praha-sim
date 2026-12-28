// The mix (levels by height, distance, snow), the single sounds of vehicles and walkers, the birds' months and hours,
// and the towers.
import { describe, expect, it } from 'vitest';
import { SINGERS } from '../../src/audio/emit-nature';
import { atStop } from '../../src/audio/emit-traffic';
import { Emitters, MAX_VOICES } from '../../src/audio/emitters';
import { bedAt, doppler, duck, dull, echo, GROUPS, groupOf, knownSound, lift } from '../../src/audio/mix';
import { Ringing } from '../../src/audio/ringing';
import { nowhere, type Ear, type SoundWorld } from '../../src/audio/scene';
import { captionOf } from '../../src/audio/soundscape';
import { LOOP_NAMES, ONCE_NAMES } from '../../src/audio/synth';
import { RINGERS } from '../../src/core/bells';
import { wgs84ToLocal } from '../../src/core/coords';
import { KIND } from '../../src/sim/kinds';

const agents = (list: [kind: number, x: number, z: number][]) => ({
  n: list.length,
  id: new Uint32Array(list.map((_, i) => i + 1)),
  kind: new Uint8Array(list.map((a) => a[0])),
  flags: new Uint8Array(list.length),
  pos: new Float32Array(list.flatMap((a) => [a[1], 0, a[2], 0])),
  presence: new Float32Array(list.length).fill(1),
});
const ear: Ear = { x: 0, y: 3, z: 0, over: 3 };

describe('the mix', () => {
  it('every computer-made sound has a group and a subtitle', () => {
    const unnamed = /^(chime|deathbell|hourbell|cock|sirentest)$/; // spoken words follow, or the tower is named
    for (const n of [...LOOP_NAMES, ...ONCE_NAMES]) {
      expect(knownSound(n), n).toBe(true);
      if (!unnamed.test(n)) expect(captionOf(n), n).not.toBeNull();
    }
    expect(GROUPS).toContain(groupOf('trambell52'));
  });
  it('the street fades with height, bells and sirens do not, the bed of the city stays', () => {
    expect(lift('car', 20)).toBe(1);
    expect(lift('car', 600)).toBeLessThan(0.15);
    expect(lift('siren', 600)).toBe(1);
    expect(lift('hourbell', 600)).toBe(1);
    expect(bedAt(300)).toBeGreaterThan(2 * bedAt(2));
    expect(bedAt(6000)).toBeLessThan(0.1);
  });
  it('distance and snow dull, walls echo, loud events press the rest down by 4 dB at most', () => {
    expect(dull(5, 0)).toBeGreaterThan(15000);
    expect(dull(300, 0)).toBeLessThan(4000);
    expect(dull(300, 1)).toBeLessThan(dull(300, 0));
    expect(echo(0, 2, 0)).toBe(0);
    expect(echo(1, 2, 0)).toBeGreaterThan(echo(0.4, 2, 0));
    expect(echo(1, 80, 0)).toBe(0);
    expect(20 * Math.log10(duck(5))).toBeGreaterThan(-4.1);
    expect(duck(0.02)).toBe(1);
    expect(doppler(20)).toBeGreaterThan(1.05);
    expect(doppler(-20)).toBeLessThan(0.96);
  });
});

describe('no jumps', () => {
  /** The largest step of the loudness of any bed between two looks. */
  function steps(make: (i: number) => [SoundWorld, Ear]): number {
    const E = new Emitters();
    let was = new Map<string, number>();
    let most = 0;
    for (let i = 0; i < 300; i++) {
      const [w, e] = make(i);
      const now = new Map(E.look(w, e, 0.1).map((x) => [x.key, x.heard]));
      expect(now.size).toBeLessThanOrEqual(MAX_VOICES);
      if (i > 0) for (const k of new Set([...was.keys(), ...now.keys()])) most = Math.max(most, Math.abs((now.get(k) ?? 0) - (was.get(k) ?? 0))); // prettier-ignore
      was = now;
    }
    return most;
  }
  const city = agents(Array.from({ length: 90 }, (_, i): [number, number, number] => [i % 5 ? KIND.car : KIND.tramT3, (i % 10) * 40 - 200, i * 8 - 360])); // prettier-ignore
  it('on a flight from the street to far above and back', () => {
    const w = { ...nowhere(city), rain: 3, wind: 8, wet: 1, woods: 20, month: 5 };
    expect(
      steps((i) => {
        const over = 3 + 900 * Math.sin((Math.PI * i) / 300) ** 2;
        return [w, { x: i, y: over, z: 0, over }];
      }),
    ).toBeLessThan(0.05);
  });
  it('at a change of the weather', () => {
    const quiet = { ...nowhere(agents([])), woods: 30, month: 10 };
    const storm = { ...quiet, rain: 14, wind: 14, wet: 1 };
    expect(steps((i) => [i < 100 || i > 200 ? quiet : storm, ear])).toBeLessThan(0.05);
  });
});

describe('single sounds', () => {
  /** Moves the first agent as `speed` says and gathers what it lets off. */
  function drive(
    kind: number,
    stops: Float32Array | null,
    speed: (t: number) => number,
    more: Partial<SoundWorld> = {},
  ) {
    const w = { ...nowhere(agents([[kind, -60, 4]])), stops, ...more };
    const E = new Emitters();
    const out: string[] = [];
    for (let i = 0; i < 400; i++) {
      w.agents.pos[0]! += speed(i / 10) * 0.1;
      E.look(w, ear, 0.1);
      out.push(...E.shots.map((s) => s.sound));
    }
    return out;
  }
  const toStop = (t: number): number => (t < 6 ? 10 : t < 26 ? 0 : 6);
  it('a tram opens its doors at a stop, not at a red light', () => {
    expect(atStop(new Float32Array([5, 5]), 0, 0)).toBe(true);
    expect(drive(KIND.tramT3, new Float32Array([0, 6]), toStop).filter((s) => s === 'doors')).toHaveLength(1);
    expect(drive(KIND.tramT3, new Float32Array([200, 6]), toStop)).not.toContain('doors');
    expect(drive(KIND.tramT3, null, toStop)).not.toContain('doors');
  });
  it('a bus lets the air out of its brakes once', () => {
    expect(drive(KIND.bus, null, toStop).filter((s) => s === 'airbrake')).toHaveLength(1);
  });
  it('steps creak in the snow only, about as fast as people walk', () => {
    const walk = (): number => 0.35;
    const near = { agents: agents([[KIND.ped, -7, 2]]) };
    const n = drive(KIND.ped, null, walk, { ...near, snow: 8 }).filter((s) =>
      s.startsWith('snowstep'),
    ).length;
    expect(n).toBeGreaterThan(14);
    expect(n).toBeLessThan(24);
    expect(drive(KIND.ped, null, walk, near)).toHaveLength(0);
  });
});

describe('birds and insects by month, hour and place', () => {
  const petrin = wgs84ToLocal(50.078473, 14.3945757);
  const grove = (x: number, z: number): number[] => Array.from({ length: 40 }, (_, i) => [x + (i % 8) * 9, 6, z + (i >> 3) * 9]).flat(); // prettier-ignore
  function sung(more: Partial<SoundWorld>, at = { x: 3000, z: 3000 }): Set<string> {
    const w = { ...nowhere(agents([])), trees: grove(at.x, at.z), woods: 40, green: true, ...more };
    const E = new Emitters();
    const out = new Set<string>();
    for (let i = 0; i < 1500; i++) {
      for (const e of E.look(w, { x: at.x, y: 3, z: at.z, over: 3 }, 0.1)) out.add(e.sound);
      for (const s of E.shots) out.add(s.sound.replace(/\d+$/, ''));
    }
    return out;
  }
  it('an April dawn sings, a January night does not', () => {
    const dawn = sung({ month: 4, sun: 0.04, hour: 6 });
    for (const s of ['blackbird', 'tit', 'spring', 'sparrows']) expect(dawn).toContain(s);
    expect(sung({ month: 1, sun: 1.5, day: false, hour: 23, temp: 0 }).size).toBe(0);
  });
  it('the nightingale only on Petřín in spring, crickets on warm summer nights', () => {
    const may = { month: 5, sun: 1.4, day: false, hour: 23, temp: 15 };
    expect(sung(may, petrin)).toContain('nightingale');
    expect(sung(may)).not.toContain('nightingale');
    expect(sung({ ...may, month: 8 }, petrin)).not.toContain('nightingale');
    expect(sung({ ...may, month: 8, temp: 19 })).toContain('crickets');
    for (const month of [5, 9, 10, 12]) expect(sung({ ...may, month, temp: 19 })).not.toContain('crickets');
    expect(sung({ ...may, month: 8, temp: 19, green: false })).not.toContain('crickets');
    expect(SINGERS.every((s) => s.month.length === 12)).toBe(true);
  });
});

describe('the towers', () => {
  function ringing(id: string, hour: number, missing = false) {
    const who = RINGERS.find((r) => r.id === id)!;
    const heard: { name: string; at: number; gain: number }[] = [];
    let t = 0;
    const R = new Ringing({
      play: (name, _x, _y, _z, gain, _near, after) => (heard.push({ name, at: t + after, gain }), true),
      missing: (name) => missing && !/bell|cock/.test(name),
    });
    const rule = who.rules[0]!;
    R.begin(
      {
        who,
        bells: rule.bells ?? who.hz.map((_, i) => i),
        s: rule.s,
        clip: rule.clip,
        strike: !!rule.strikes,
        hour,
      },
      30,
    );
    for (; t < 200; t += 0.1) R.update(0.1);
    return { heard, left: R.waiting };
  }
  it('the clock counts the hours of the day after Death and the cock', () => {
    const { heard, left } = ringing('orloj', 16);
    expect(left).toBe(0);
    const hours = heard.filter((h) => h.name === 'hourbell');
    expect(hours).toHaveLength(16);
    expect(hours[1]!.at - hours[0]!.at).toBeCloseTo(3.85, 1);
    expect(heard.map((h) => h.name).lastIndexOf('deathbell')).toBeLessThan(heard.findIndex((h) => h.name === 'cock')); // prettier-ignore
  });
  it('the Loreto strikes the hours of a clock face', () => {
    expect(ringing('loreta', 15).heard.filter((h) => h.name === 'loretahour')).toHaveLength(3);
    expect(ringing('loreta', 12).heard.filter((h) => h.name === 'loretahour')).toHaveLength(12);
  });
  it('common bells ring from recorded strokes at their own pitch, heavy ones are computed', () => {
    const [ludmila, vitus] = [ringing('st-ludmila', 12).heard, ringing('st-vitus', 12).heard];
    expect(ludmila.every((h) => /^(strokea|loretahour)$/.test(h.name))).toBe(true);
    expect(vitus.every((h) => /^bell\d+$/.test(h.name))).toBe(true);
    expect(ringing('st-ludmila', 12, true).heard.every((h) => h.name === 'bell330')).toBe(true);
  });
  it('a recorded ringing gives way to single strokes when its file does not come', () => {
    expect(ringing('st-adalbert', 9).heard.map((h) => h.name)).toEqual(['adalbertring']);
    const made = ringing('st-adalbert', 9, true).heard;
    expect(made.length).toBeGreaterThan(20);
    expect(made[0]!.gain).toBeLessThan(0.6 * Math.max(...made.map((h) => h.gain))); // it is pulled up slowly
  });
});

// What finished construction projects change in the traffic and the tram lines (M8 part 5).
import { describe, expect, it } from 'vitest';
import type { MacroFlows } from '../../../src/sim/traffic/demand';
import { ProjectFlows, type ProjectFlowsFile } from '../../../src/sim/traffic/project-flows';

const N = 4;
const macro = (): MacroFlows => ({
  flow: new Uint16Array(24 * N).map((_, i) => [100, 200, 0, 50][i % N]!),
  speed: new Uint8Array(24 * N).fill(40),
  heavy: new Uint8Array([100, 50, 0, 0]),
  n: N,
});
const file: ProjectFlowsFile = {
  version: 1,
  trams: null,
  projects: {
    ring: { link: [0, 1], vehicles: [-120, 480], lorries: [-240, 0], percent: [0, -5] },
    houses: { link: [1, 1], vehicles: [240, 240], lorries: [12, 0], percent: [1, 0] },
  },
};
const daily = (m: MacroFlows, l: number): number => {
  let s = 0;
  for (let h = 0; h < 24; h++) s += m.flow[h * N + l]!;
  return s;
};

describe('project flows', () => {
  it('takes lorries away and adds cars', () => {
    const m = macro();
    new ProjectFlows(m, file).apply(['ring']);
    expect(daily(m, 0)).toBe(2400 - 120);
    expect(m.heavy![0]).toBe(0); // 240 of 2400 were lorries, all of them passing through
    expect(daily(m, 1)).toBe(4800 + 480);
    expect(m.heavy![1]).toBe(Math.round((240 / 5280) * 1000));
  });

  it('adds up the changes of several projects, in any order', () => {
    const a = macro();
    const b = macro();
    new ProjectFlows(a, file).apply(['ring', 'houses']);
    new ProjectFlows(b, file).apply(['houses', 'ring']);
    expect(a.flow).toEqual(b.flow);
    expect(a.heavy).toEqual(b.heavy);
    expect(daily(a, 1)).toBe(4800 + 480 + 240);
  });

  it('gives a street with no traffic today the daily course of the whole area', () => {
    const m = macro();
    new ProjectFlows(m, file).apply(['houses']);
    expect(daily(m, 2)).toBe(240);
  });

  it('brings back exactly today', () => {
    const m = macro();
    const p = new ProjectFlows(m, file);
    p.apply(['ring', 'houses']);
    p.apply([]);
    expect(m).toEqual(macro());
  });
});

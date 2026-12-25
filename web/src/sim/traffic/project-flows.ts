// project_flows.json (pipeline demand/projects.py): what each construction project changes in the daily
// traffic of the streets. The changes of the finished ones are added to the macro flows in place; cars and
// lorries follow little by little, as they always follow the demand.
import type { MacroFlows } from './demand';

interface Change {
  /** Directed links, each as the step from the one before. */
  link: number[];
  /** More vehicles a day there, lorries included. */
  vehicles: number[];
  lorries: number[];
  /** Change of the vehicle and lorry kilometres of the whole area, %. */
  percent: [number, number];
}

export interface ProjectFlowsFile {
  version: number;
  projects: Record<string, Change>;
  /** The project whose planned tram lines transit.bin carries (days bits 8 and 16). */
  trams: string | null;
}

export class ProjectFlows {
  private readonly flow: Uint16Array;
  private readonly heavy: Uint8Array | null;
  /** Vehicles a day per link of the published flows. */
  private readonly daily: Float32Array;
  /** Share of a day's traffic by hour over the whole area, for a link with none today. */
  private readonly hours = new Float64Array(24);
  /** Links changed by the projects finished now. */
  private readonly touched = new Set<number>();

  constructor(
    private readonly macro: MacroFlows,
    private readonly file: ProjectFlowsFile,
  ) {
    const n = macro.n;
    this.flow = macro.flow.slice();
    this.heavy = macro.heavy?.slice() ?? null;
    this.daily = new Float32Array(n);
    let all = 0;
    for (let h = 0; h < 24; h++)
      for (let l = 0; l < n; l++) {
        const q = macro.flow[h * n + l]!;
        this.daily[l] = this.daily[l]! + q;
        this.hours[h] = this.hours[h]! + q;
        all += q;
      }
    for (let h = 0; h < 24; h++) this.hours[h] = all > 0 ? this.hours[h]! / all : 1 / 24;
  }

  /** Lay the changes of these projects over the published flows; returns the links that differ from them. */
  apply(done: readonly string[]): number {
    const { macro, daily } = this;
    const n = macro.n;
    for (const l of this.touched) {
      for (let h = 0; h < 24; h++) macro.flow[h * n + l] = this.flow[h * n + l]!;
      if (this.heavy) macro.heavy![l] = this.heavy[l]!;
    }
    this.touched.clear();
    const cars = new Map<number, number>();
    const lorries = new Map<number, number>();
    for (const id of done) {
      const c = this.file.projects[id];
      if (!c) continue;
      let l = 0;
      for (let i = 0; i < c.link.length; i++) {
        l += c.link[i]!;
        cars.set(l, (cars.get(l) ?? 0) + c.vehicles[i]!);
        lorries.set(l, (lorries.get(l) ?? 0) + c.lorries[i]!);
      }
    }
    for (const [l, more] of cars) {
      if (l >= n) continue;
      this.touched.add(l);
      const old = daily[l]!;
      const now = Math.max(0, old + more);
      for (let h = 0; h < 24; h++) {
        const q = old > 0 ? (this.flow[h * n + l]! * now) / old : now * this.hours[h]!;
        macro.flow[h * n + l] = Math.min(65535, Math.round(q));
      }
      if (this.heavy && now > 0) {
        const was = (this.heavy[l]! / 1000) * old;
        const share = Math.max(0, was + lorries.get(l)!) / now;
        macro.heavy![l] = Math.min(255, Math.round(share * 1000));
      }
    }
    return this.touched.size;
  }
}

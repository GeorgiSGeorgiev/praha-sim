// Technical works (part type `works`; pipeline landmarks/works.py): tanks and gas bells with their railings and
// ladders, the walkways between them, pipes on supports, settling basins, channels, link buildings and what
// stands in the yard. Everything that is not a volume of its own (railings, ribs, rungs, lamps, fences) lies in
// the near band and dissolves with distance. The bridges of the basins turn, so they are not built here but in
// ../scrapers.ts.
import { frame, rgb, shade, shifted, type Geom, type Rgb } from '../geom';
import type { Landmark, LandmarkPart, Works, WorksTank } from '../types';
import type { LandmarkGeoms } from './index';
import { goods } from './yard';
import { bar, type P3, rail, tube } from './works-kit';

const SIDES = 48;
const SINK = 0.8;
const STEEL: Rgb = rgb('#C9CCCD', '#C9CCCD');
const DARK: Rgb = [0.05, 0.055, 0.06];
const CONCRETE: Rgb = rgb('#A6A398', '#A6A398');

/** A point of a circle; angle 0 looks north, turning to the east. */
const on = (q: WorksTank, a: number, r: number, y: number): P3 => ({
  x: q.at[0] + Math.sin(a) * r,
  y,
  z: q.at[1] - Math.cos(a) * r,
});

/** A round wall in panels, each a shade of its own, so the sheets of the cladding show. */
function shell(g: Geom, q: WorksTank, rings: [number, number][], c: Rgb, vary = 0.05): void {
  for (let j = 1; j < rings.length; j++) {
    const [r0, y0] = rings[j - 1]!;
    const [r1, y1] = rings[j]!;
    for (let i = 0; i < SIDES; i++) {
      const [a, b] = [(i / SIDES) * 2 * Math.PI, ((i + 1) / SIDES) * 2 * Math.PI];
      const col = shade(c, 1 - vary / 2 + (vary * ((i * 7 + j * 3) % 5)) / 4);
      if (r1 < 1e-3) g.tri(on(q, b, r0, y0), on(q, a, r0, y0), on(q, 0, 0, y1), col);
      else g.quad(on(q, b, r0, y0), on(q, a, r0, y0), on(q, a, r1, y1), on(q, b, r1, y1), col);
    }
  }
}

/** A railing round a tank. */
function ringRail(g: Geom, q: WorksTank, r: number, y: number, c: Rgb): void {
  for (let i = 0; i < SIDES; i++) {
    const [a, b] = [(i / SIDES) * 2 * Math.PI, ((i + 1) / SIDES) * 2 * Math.PI];
    g.beam(on(q, a, r, y), on(q, a, r, y + 1.1), 0.06, c);
    for (const h of [0.55, 1.1]) g.beam(on(q, a, r, y + h), on(q, b, r, y + h), 0.06, c);
  }
}

function ladder(g: Geom, q: WorksTank, az: number, r: number, top: number): void {
  const a = (az * Math.PI) / 180;
  const w = 0.3 / r;
  for (const s of [-w, w])
    g.beam(on(q, a + s, r + 0.25, q.y), on(q, a + s, r + 0.25, top + 1.1), 0.07, STEEL);
  for (let y = q.y + 0.4; y < top; y += 0.4)
    g.beam(on(q, a - w, r + 0.25, y), on(q, a + w, r + 0.25, y), 0.05, STEEL);
  // the cage starts out of reach
  for (let y = q.y + 2.6; y < top + 1; y += 1.2) {
    g.beam(on(q, a - w, r + 0.25, y), on(q, a - w, r + 0.95, y), 0.05, STEEL);
    g.beam(on(q, a - w, r + 0.95, y), on(q, a + w, r + 0.95, y), 0.05, STEEL);
    g.beam(on(q, a + w, r + 0.95, y), on(q, a + w, r + 0.25, y), 0.05, STEEL);
  }
}

function tank(G: LandmarkGeoms, q: WorksTank): void {
  const g = G.main;
  const wall = rgb(q.wall, '#8FA79A');
  const cap = rgb(q.cap, '#B9BEBF');
  const { r } = q;
  const [eave, top] = [q.y + q.eave, q.y + q.top];
  const low = q.legs ? q.y + q.legs : q.foot - SINK;
  if (q.legs) {
    // a silo on a frame: its hopper hangs between the legs
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      bar(g, on(q, a, r * 0.95, q.foot - SINK), on(q, a, r * 0.95, low + 0.4), 0.45, STEEL);
      g.beam(on(q, a, r * 0.95, q.y + 0.4), on(q, a + Math.PI / 2, r * 0.95, low), 0.2, STEEL);
    }
    shell(g, q, [[0, q.y + q.legs * 0.4], [r, low]], shade(cap, 0.8)); // prettier-ignore
  }
  if (q.band) {
    const [a, b] = [q.y + q.band[0], q.y + q.band[1]];
    shell(g, q, [[r, low], [r, a]], wall); // prettier-ignore
    shell(g, q, [[r, a], [r, b]], rgb(q.band[2], '#A8452F')); // prettier-ignore
    shell(g, q, [[r, b], [r, eave]], wall); // prettier-ignore
  } else shell(g, q, [[r, low], [r, eave]], wall); // prettier-ignore
  if (q.ribs)
    for (let i = 0; i < q.ribs; i++) {
      const a = (i / q.ribs) * 2 * Math.PI;
      G.near.beam(on(q, a, r + 0.03, low), on(q, a, r + 0.03, eave), 0.22, shade(wall, 0.35));
    }
  const railing = q.rail ? rgb(q.rail, '#C9A24A') : STEEL;
  switch (q.roof) {
    case 'hub': {
      // a sheet-metal cone up to a round hub with a machine house's flat lid
      const hub = r * 0.255;
      const y = q.y + q.eave + 0.62 * (q.top - q.eave);
      shell(g, q, [[r, eave], [r + 0.18, eave], [r + 0.12, eave + 0.35], [hub, y], [hub, top], [0, top]], cap, 0.09); // prettier-ignore
      ringRail(G.near, q, hub, top, railing);
      G.near.box({ ...frame(q.at[0], q.at[1], 20), x: q.at[0] + 0.5 }, 1.5, 1.1, top, top + 0.9, CONCRETE);
      ringRail(G.near, q, r - 0.1, eave + 0.35, STEEL);
      break;
    }
    case 'bell': {
      // a gas bell in its tank: a gallery on the rim, the bell with crossed braces, a shallow dome
      const b = r - 0.95;
      const shoulder = q.y + q.eave + 0.55 * (q.top - q.eave);
      shell(g, q, [[r, eave], [b, eave], [b, shoulder]], shade(cap, 0.8)); // prettier-ignore
      const rise = top - shoulder;
      shell(g, q, [[b, shoulder], [b * 0.8, shoulder + 0.42 * rise], [b * 0.5, shoulder + 0.77 * rise], [b * 0.22, shoulder + 0.96 * rise], [0, top]], cap, 0.08); // prettier-ignore
      ringRail(G.near, q, r - 0.08, eave, STEEL);
      ringRail(G.near, q, b - 0.05, shoulder, railing);
      const n = 16;
      for (let i = 0; i < n; i++) {
        const [a, c] = [(i / n) * 2 * Math.PI, ((i + 1) / n) * 2 * Math.PI];
        g.beam(on(q, a, b + 0.3, eave), on(q, a, b + 0.3, shoulder), 0.18, STEEL);
        // (three stretches, so the brace follows the round)
        for (let k = 0; k < 3; k++) {
          const at = (t: number) =>
            on(q, a + (c - a) * t, b + 0.3, eave + (shoulder - eave) * (i % 2 ? 1 - t : t));
          g.beam(at(k / 3), at((k + 1) / 3), 0.14, STEEL);
        }
      }
      break;
    }
    case 'disc': {
      const d = r * 0.36;
      shell(g, q, [[r, eave], [r + 0.12, eave], [r + 0.12, eave + 0.25], [d, eave + 0.3], [d, top], [0, top]], cap, 0.1); // prettier-ignore
      ringRail(G.near, q, r - 0.05, eave + 0.25, STEEL);
      break;
    }
    case 'shaft': {
      // the tower between four tanks: a round walk at the top, a dome down in the middle
      const inner = r - 1.6;
      const floor = top;
      shell(g, q, [[r, eave], [inner, eave], [inner, floor - 0.6], [0, floor - 0.6]], shade(CONCRETE, 0.8)); // prettier-ignore
      shell(g, q, [[inner * 0.8, floor - 0.6], [inner * 0.72, floor - 0.1], [inner * 0.4, floor + 0.35], [0, floor + 0.55]], cap); // prettier-ignore
      ringRail(G.near, q, r - 0.05, eave, STEEL);
      ringRail(G.near, q, inner, eave, STEEL);
      break;
    }
    case 'cone':
      shell(g, q, [[r, eave], [r * 0.12, top], [0, top]], cap); // prettier-ignore
      ringRail(G.near, q, r, eave, railing);
      break;
    default:
      shell(g, q, [[r, eave], [0, top]], cap); // prettier-ignore
  }
  if (q.ladder !== undefined) ladder(G.near, q, q.ladder, r, eave);
}

/** A steel walkway with railings; a long one stands on a post in the middle. */
function walk(G: LandmarkGeoms, a: P3, b: P3, w: number): void {
  const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  const [nx, nz] = [(-(b.z - a.z) / l) * (w / 2), ((b.x - a.x) / l) * (w / 2)];
  const at = (p: P3, s: number, y: number): P3 => ({ x: p.x + s * nx, y: p.y + y, z: p.z + s * nz });
  const g = G.main;
  const c = shade(STEEL, 0.75);
  g.quad(at(a, 1, 0), at(b, 1, 0), at(b, -1, 0), at(a, -1, 0), c);
  g.quad(at(a, -1, -0.25), at(b, -1, -0.25), at(b, 1, -0.25), at(a, 1, -0.25), shade(c, 0.6));
  for (const s of [-1, 1]) {
    g.beam(at(a, s, -0.12), at(b, s, -0.12), 0.25, c);
    rail(G.near, at(a, s, 0), at(b, s, 0), STEEL);
  }
}

/** Height of a pipe's line [x, z, y] where it passes nearest to a point. */
export function heightAt(line: number[][], x: number, z: number): number {
  let [best, y] = [Infinity, line[0]![2]!];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const [dx, dz] = [b[0]! - a[0]!, b[1]! - a[1]!];
    const l2 = dx * dx + dz * dz;
    if (l2 < 1e-6) continue; // (a stretch straight down)
    const t = Math.min(1, Math.max(0, ((x - a[0]!) * dx + (z - a[1]!) * dz) / l2));
    const d = Math.hypot(a[0]! + dx * t - x, a[1]! + dz * t - z);
    if (d < best) [best, y] = [d, a[2]! + (b[2]! - a[2]!) * t];
  }
  return y;
}

/** The two arched trusses beside a bridge's deck: chords, posts, crossed braces, a railing. */
function truss(G: LandmarkGeoms, q: NonNullable<Works['trusses']>[number]): void {
  const g = G.main;
  const c = rgb(q.colour, '#7F878A');
  const [a, b] = [q.from, q.to];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [nx, nz] = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
  const n = 2 * Math.round(l / 8);
  const end = q.end ?? q.h * 0.4;
  const high = (t: number) => end + (q.h - end) * (1 - (2 * t - 1) ** 2);
  for (const s of [-1, 1]) {
    const at = (i: number, up: number): P3 => {
      const t = i / n;
      return {
        x: a[0] + (b[0] - a[0]) * t + (s * nx * q.w) / 2,
        y: a[2] + (b[2] - a[2]) * t + up,
        z: a[1] + (b[1] - a[1]) * t + (s * nz * q.w) / 2,
      };
    };
    for (let i = 0; i <= n; i++) {
      g.beam(at(i, -0.45), at(i, high(i / n)), 0.2, c);
      if (i === n) break;
      g.beam(at(i, high(i / n)), at(i + 1, high((i + 1) / n)), 0.32, c);
      g.beam(at(i, -0.3), at(i + 1, -0.3), 0.42, c);
      // the braces fall towards the middle
      const [p, r] = i < n / 2 ? [i, i + 1] : [i + 1, i];
      g.beam(at(p, high(p / n)), at(r, -0.1), 0.14, c);
      for (const h of [0.6, 1.1]) G.near.beam(at(i, h), at(i + 1, h), 0.06, c);
    }
  }
}

export function works(G: LandmarkGeoms, _lm: Landmark, p: LandmarkPart): void {
  const w = p.works;
  if (!w) return;
  const g = G.main;
  for (const q of w.tanks ?? []) tank(G, q);
  for (const q of w.walks ?? []) {
    const [a, b] = [q.from, q.to];
    walk(G, { x: a[0], y: a[2], z: a[1] }, { x: b[0], y: b[2], z: b[1] }, q.w ?? 1.1);
  }
  for (const q of w.pipes ?? []) {
    const c = rgb(q.colour, '#D3D5D4');
    const n = q.n ?? 1;
    const gap = q.gap ?? q.d * 1.7;
    for (let i = 0; i < n; i++) tube(g, q.line, q.d, (i - (n - 1) / 2) * gap, c);
    const wide = (n - 1) * gap + q.d + 0.3;
    for (const [x, z, foot, , az] of q.posts) {
      // up to the pipe as it is drawn: straight from bend to bend, whatever the ground below does
      const y = heightAt(q.line, x, z);
      const f = frame(x, z, az + 90); // across the pipe
      const under = y - q.d / 2;
      const legs = wide > 1.6 ? [-0.5, 0.5] : [0];
      for (const s of legs) {
        const k = shifted(f, 0, s * (wide - 0.2));
        G.main.beam({ x: k.x, y: foot - SINK, z: k.z }, { x: k.x, y: under, z: k.z }, 0.2, shade(STEEL, 0.6));
      }
      g.box(f, 0.22, wide, under - 0.2, under + 0.02, shade(STEEL, 0.6));
    }
  }
  for (const q of w.boxes ?? []) {
    const f = frame(q.at[0], q.at[1], q.az);
    const wall = rgb(q.wall, '#B8B5AC');
    g.box(f, q.w, q.d, q.y - SINK, q.y + q.h, wall);
    g.box(f, q.w + 0.3, q.d + 0.3, q.y + q.h, q.y + q.h + 0.25, rgb(q.roof, '#8C8F90'));
  }
  for (const q of w.basins ?? []) {
    // the rim stands a little over the grass, the way of the bridge's wheel on it; the channel, the water
    const t = { at: q.at, r: q.r, y: q.y, foot: q.y } as WorksTank;
    const dry = q.floor !== undefined;
    const water = dry ? rgb(q.floor, '#A98F6E') : rgb(q.water, '#2E4238');
    shell(g, t, [[q.r, q.y - SINK], [q.r, q.y + 0.4], [q.r - 0.55, q.y + 0.4], [q.r - 0.55, q.y]], CONCRETE); // prettier-ignore
    shell(g, t, [[q.r - 0.55, q.y], [q.r - 1.6, q.y]], DARK, 0); // prettier-ignore
    shell(g, t, [[q.r - 1.6, q.y], [q.r - 1.6, q.y + 0.22], [q.r - 1.9, q.y + 0.22], [q.r - 1.9, q.y + 0.03]], shade(CONCRETE, 0.85)); // prettier-ignore
    const r = q.r - 1.9;
    if (dry)
      // a drained floor: rust and dry sludge in rings round the middle
      for (const [a, b, k] of [
        [1, 0.72, 1],
        [0.72, 0.45, 0.9],
        [0.45, 0.22, 1.06],
        [0.22, 0, 0.7],
      ] as const)
        // prettier-ignore
        shell(g, t, [[r * a, q.y + 0.03], [r * b, q.y + 0.03]], shade(water, k), 0.06);
    else
      shell(
        g,
        t,
        [
          [r, q.y + 0.03],
          [0, q.y + 0.03],
        ],
        water,
        0,
      );
    shell(g, t, [[1.5, q.y], [1.5, q.y + 0.9], [0, q.y + 0.9]], CONCRETE); // prettier-ignore
  }
  for (const q of w.lanes ?? []) {
    // channels: w is the way along the walls between the `nu` lanes laid out over d
    const f = frame(q.at[0], q.at[1], q.az);
    const c = rgb(q.water, '#39453C');
    g.box(f, q.w, q.d, q.y - 2 * SINK, q.y + 0.02, c);
    const edge = (u: number, v: number, a: number, b: number, h: number, col: Rgb) =>
      g.box(shifted(f, u, v), a, b, q.y - 2 * SINK, q.y + h, col);
    for (const s of [-1, 1]) {
      edge(0, (s * q.d) / 2, q.w + 0.6, 0.6, 0.5, CONCRETE);
      edge((s * q.w) / 2, 0, 0.6, q.d + 0.6, 0.5, CONCRETE);
    }
    const [du, dv] = [q.w / q.nv, q.d / q.nu];
    for (let i = 1; i < q.nu; i++) edge(0, -q.d / 2 + i * dv, q.w, 0.45, 0.42, shade(CONCRETE, 0.92));
    for (let j = 1; j < q.nv; j++) edge(-q.w / 2 + j * du, 0, 0.7, q.d, 0.46, shade(CONCRETE, 0.86));
    if (q.slabs)
      for (let i = 0; i < q.nu; i++)
        for (let j = 0; j < q.nv; j++) {
          const at = shifted(f, -q.w / 2 + (j + 0.5) * du, -q.d / 2 + (i + 0.3) * dv);
          const k = 0.86 + 0.05 * ((i * 5 + j * 3) % 4);
          g.box(at, du * 0.8, dv * 0.32, q.y, q.y + 0.34, shade(CONCRETE, k));
        }
  }
  for (const q of w.trusses ?? []) truss(G, q);
  goods(G, w);
}

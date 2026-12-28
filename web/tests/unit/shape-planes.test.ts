// No two faces of different colours lie in one plane, one upon the other: the picture flickers between them
// (user 2026-12-24: "a panel that keeps appearing and disappearing" at the back of the buses).
import { BODIES, carBody } from '../../src/render/agents/car-bodies';
import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import * as bikes from '../../src/render/agents/bike-shapes';
import { dogShape, pramShape } from '../../src/render/agents/companions';
import { personShape, plainPersonShape, tinyPersonShape } from '../../src/render/agents/person-shape';
import * as service from '../../src/render/agents/service-shapes';
import * as signals from '../../src/render/agents/signal-shapes';
import * as trams from '../../src/render/agents/tram-shapes';
import * as vehicles from '../../src/render/agents/vehicle-shapes';
import * as fairs from '../../src/render/fairs/shapes';
import * as stands from '../../src/render/fairs/stands';
import { KIND, kindLook, type KindLook } from '../../src/sim/kinds';

const unit: KindLook = { length: 1, width: 1, height: 1, lift: 0, color: 0, sprite: 0 };
type Make = (l: KindLook) => THREE.BufferGeometry;
const L = kindLook;
const ALL: [string, KindLook, Make][] = [
  ['bus', L(KIND.bus), vehicles.busShape],
  ...Object.keys(BODIES).map((k): [string, KindLook, Make] => [
    `car body ${k}`,
    L(Number(k)),
    () => carBody(Number(k), Number(k) === KIND.car ? service.policeParts : undefined),
  ]),
  ['van', L(KIND.van), (l) => vehicles.vanShape(l, service.ambulanceParts)],
  ['tram', L(KIND.tram), vehicles.tramShape],
  ['metro', L(KIND.metro), vehicles.metroShape],
  ['train', L(KIND.train), vehicles.trainShape],
  ['funicular', L(KIND.funicular), vehicles.funicularShape],
  ['ferry', L(KIND.ferry), vehicles.ferryShape],
  ['tram T3', L(KIND.tramT3), trams.t3Shape],
  ['tram 52T', L(KIND.tram52), trams.tram52Shape],
  ['tram T6A5', L(KIND.tramT6), trams.t6Shape],
  ['tram 14T', L(KIND.tram14), trams.tram14Shape],
  ['recovery tram', L(KIND.tramTow), trams.recoveryTramShape],
  ['truck 3.5 t', L(KIND.truck35), service.lightTruckShape],
  ['tractor', L(KIND.tractor), service.tractorShape],
  ['trailer', L(KIND.trailer), service.trailerShape],
  ['sweeper', L(KIND.sweeper), service.sweeperShape],
  ['truck', { ...unit }, service.rigidShape],
  ['fire truck', { ...unit }, service.fireShape],
  ['bike', L(KIND.bicycle), bikes.bikeShape],
  ['motorcycle', L(KIND.motorcycle), bikes.motoShape],
  ['signal', L(KIND.sigCarRed), signals.carSignalShape],
  ['person', { ...unit, height: 1.72 }, () => personShape(1, 1)],
  ['person farther off', { ...unit, height: 1.72 }, () => plainPersonShape(1, 1)],
  ['person far off', { ...unit, height: 1.72 }, () => tinyPersonShape(1, 1)],
  ['dog', { ...unit, width: 0.3, height: 0.66 }, dogShape],
  ['pram', { ...unit, width: 0.6, height: 1.05 }, pramShape],
  ['market hut', unit, fairs.hutShape],
  ['tent', unit, fairs.gazeboShape],
  ['carp stand', unit, fairs.carpShape],
  ['table', unit, fairs.tableShape],
  ['stage', unit, fairs.marketStageShape],
  ['awning', unit, stands.awningShape],
  ['pagoda', unit, stands.pagodaShape],
];

interface Tri {
  p: number[][];
  opt: number;
  col: string;
}

/** Area (m²) common to two triangles given in the plane (Sutherland–Hodgman). */
function common(a: number[][], b: number[][]): number {
  const area = (q: number[][]): number => {
    let s = 0;
    for (let i = 0; i < q.length; i++) {
      const [x, y] = q[i]!;
      const [u, v] = q[(i + 1) % q.length]!;
      s += x! * v! - u! * y!;
    }
    return s / 2;
  };
  if (area(b) < 0) b = [...b].reverse();
  let q = a;
  for (let i = 0; i < 3 && q.length; i++) {
    const [ax, ay] = b[i]!;
    const [bx, by] = b[(i + 1) % 3]!;
    const side = (r: number[]): number => (bx! - ax!) * (r[1]! - ay!) - (by! - ay!) * (r[0]! - ax!);
    const out: number[][] = [];
    for (let k = 0; k < q.length; k++) {
      const [c, d] = [q[k]!, q[(k + 1) % q.length]!];
      const [sc, sd] = [side(c), side(d)];
      if (sc >= 0) out.push(c);
      if (sc >= 0 !== sd >= 0) {
        const t = sc / (sc - sd);
        out.push([c[0]! + (d[0]! - c[0]!) * t, c[1]! + (d[1]! - c[1]!) * t]);
      }
    }
    q = out;
  }
  return Math.abs(area(q));
}

/** Faces in one plane, looking the same way, of two colours: [area m², where]. */
function fights(g: THREE.BufferGeometry, l: KindLook): string[] {
  const P = g.getAttribute('position');
  const F = g.getAttribute('aFixed');
  const C = g.getAttribute('color');
  const O = g.getAttribute('aOpt');
  const planes = new Map<string, Tri[]>();
  for (let t = 0; t + 2 < P.count; t += 3) {
    const p = [0, 1, 2].map((k) => [
      P.getX(t + k) * l.length,
      P.getY(t + k) * l.height,
      P.getZ(t + k) * l.width,
    ]);
    const [u, v] = [1, 2].map((k) => p[k]!.map((c, i) => c - p[0]![i]!)) as [number[], number[]];
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const m = Math.hypot(...n);
    if (m < 1e-6) continue;
    const w = n.map((c) => c / m);
    if (w[1]! < -0.99) continue; // (undersides: nobody sees them)
    const d = w.reduce((s, c, i) => s + c * p[0]![i]!, 0);
    const key = [...w.map((c) => (Math.round(c * 200) + 0) | 0), Math.round(d * 250)].join();
    const ax = [0, 1, 2].filter((i) => i !== w.map(Math.abs).indexOf(Math.max(...w.map(Math.abs))));
    const f = F.getW(t);
    const col =
      f > 0
        ? `${F.getX(t).toFixed(3)},${F.getY(t).toFixed(3)},${F.getZ(t).toFixed(3)}`
        : `own ${C.getX(t).toFixed(2)}`;
    const T = { p: p.map((q) => ax.map((i) => q[i]!)), opt: O ? O.getX(t) : 0, col };
    const at = planes.get(key);
    if (at) at.push(T);
    else planes.set(key, [T]);
  }
  const out = new Map<string, number>();
  for (const [key, T] of planes)
    for (let i = 0; i < T.length; i++)
      for (let j = i + 1; j < T.length; j++) {
        const [a, b] = [T[i]!, T[j]!];
        // (parts of different options may never show together)
        if (a.col === b.col || (a.opt !== b.opt && a.opt && b.opt)) continue;
        const s = common(a.p, b.p);
        const k = `plane ${key}: ${a.col} (${a.opt}) on ${b.col} (${b.opt})`;
        if (s > 1e-4) out.set(k, (out.get(k) ?? 0) + s);
      }
  return [...out].filter(([, s]) => s > 0.004).map(([k, s]) => `${s.toFixed(3)} m² ${k}`);
}

describe('faces in one plane', () => {
  it.each(ALL)('%s has no two of different colours', (_, look, make) => {
    expect(fights(make(look), look)).toEqual([]);
  });
});

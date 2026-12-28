// Vehicle shapes from afar (1 × 1 × 1, base at y = 0, length along +x), scaled per instance by the kind's
// size. Vertex colours darken glass and wheels; the instance colour tints the body.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GeoBuilder, type P } from './geo-builder';
import { DARK, GLASS, LIGHT, TAIL } from './vehicle-shapes';
import { KIND, KIND_LOOK } from '../../sim/kinds';

function box(x0: number, x1: number, y0: number, y1: number, w: number, shade: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, w).translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
  const c = new Float32Array(g.getAttribute('position').count * 3).fill(shade);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

/** A wheel seen from its side: a flat disc just outside the body, dark. */
function discs(b: GeoBuilder, xs: readonly number[], r: number, hw: number): void {
  b.set(1, DARK);
  for (const x of xs)
    for (const z of [hw + 0.01, -hw - 0.01]) {
      const at = (k: number): P => [
        x + r * Math.cos((k * Math.PI) / 3),
        r + r * Math.sin((k * Math.PI) / 3),
        z,
      ];
      for (let k = 1; k < 5; k++) b.tri(at(0), at(k), at(k + 1), [x, r, 0]);
    }
}

/** Head and tail lamps as flat panes on both ends. */
function panes(b: GeoBuilder, h: number, hw: number, y: number, inset: number): void {
  for (const s of [1, -1]) {
    b.set(1, s > 0 ? LIGHT : TAIL);
    const x = s * (h + 0.01);
    for (const z of [1, -1]) {
      const [z0, z1] = [z * (hw - inset - 0.3), z * (hw - inset)];
      b.quad([x, y, z0], [x, y, z1], [x, y + 0.14, z1], [x, y + 0.14, z0], [0, y, 0]);
    }
  }
}

/**
 * A car from afar: the lines of the near one (car-bodies.ts) with a quarter of its faces: bonnet, waist and boot, a glass
 * house narrower at the top, roof, middle pillar, wheels, lamps. It was a box on a box, and from the air whole streets
 * of them looked like toys (user 2026-12-28). Its lamps tell one driving from one parked (their light: batch.ts).
 */
export function farCarShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const { length: L, width: W, height: H } = KIND_LOOK[KIND.car]!;
  const [h, hw] = [L / 2, W / 2];
  b.set(1);
  // prettier-ignore
  b.prism([[h, 0.26], [h, 0.6], [h - 0.3, 0.8], [h - 1.35, 0.9], [-h + 0.45, 0.95], [-h, 0.82], [-h, 0.26]], -hw, hw);
  const [w0, w1] = [hw - 0.1, hw - 0.27];
  const foot = [h - 1.25, -h + 0.35] as const;
  const top = [h - 2.1, -h + 1.2] as const;
  const [y0, y1] = [0.88, H - 0.07];
  const c: P = [(top[0] + top[1]) / 2, 1, 0];
  b.set(1, GLASS);
  for (const i of [0, 1])
    b.quad([foot[i]!, y0, -w0], [foot[i]!, y0, w0], [top[i]!, y1, w1], [top[i]!, y1, -w1], c);
  for (const z of [1, -1]) b.quad([foot[0], y0, z * w0], [top[0], y1, z * w1], [top[1], y1, z * w1], [foot[1], y0, z * w0], c); // prettier-ignore
  b.set(1);
  b.box(top[1], top[0], y1 - 0.01, H, -w1, w1);
  const m = (top[0] + top[1]) / 2;
  for (const z of [1, -1]) b.quad([m - 0.06, y0, z * (w0 + 0.02)], [m + 0.06, y0, z * (w0 + 0.02)], [m + 0.06, y1, z * (w1 + 0.02)], [m - 0.06, y1, z * (w1 + 0.02)], c); // prettier-ignore
  discs(b, [h - 0.88, -h + 0.95], 0.31, hw);
  panes(b, h, hw, 0.52, 0.2);
  return b.build(L, H, W);
}

/** A van from afar: its sloping front, windscreen and cab windows, wheels and lamps. */
export function farVanShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const { length: L, width: W, height: H } = KIND_LOOK[KIND.van]!;
  const [h, hw] = [L / 2, W / 2];
  b.set(1);
  // prettier-ignore
  b.prism([[h, 0.35], [h, 1.05], [h - 0.3, 1.2], [h - 1.15, H], [-h, H], [-h, 0.35]], -hw, hw);
  b.set(1, GLASS);
  const c: P = [-h, 0, 0];
  b.quad([h - 0.32, 1.27, -hw + 0.12], [h - 0.32, 1.27, hw - 0.12], [h - 1.0, H - 0.2, hw - 0.16], [h - 1.0, H - 0.2, -hw + 0.16], c); // prettier-ignore
  for (const z of [hw + 0.01, -hw - 0.01]) b.quad([h - 0.75, 1.3, z], [h - 1.9, 1.3, z], [h - 1.9, 1.95, z], [h - 1.15, 1.95, z], [0, 1, 0]); // prettier-ignore
  discs(b, [h - 0.95, -h + 1.05], 0.34, hw);
  panes(b, h, hw, 0.8, 0.08);
  return b.build(L, H, W);
}

/** A lorry from afar: the cab, a gap, the box behind it, wheels and lamps. */
export function farLorryShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const { length: L, width: W, height: H } = KIND_LOOK[KIND.truck]!;
  const [h, hw] = [L / 2, W / 2];
  const back = h - 1.75;
  b.set(1);
  b.box(back, h, 0.45, H * 0.82, -hw + 0.05, hw - 0.05);
  b.box(-h, back - 0.25, 0.95, H, -hw, hw);
  b.set(1, DARK);
  b.box(-h + 0.1, back, 0.5, 0.95, -hw + 0.3, hw - 0.3);
  b.set(1, GLASS);
  const [y0, y1] = [H * 0.45, H * 0.74];
  b.quad([h + 0.01, y0, -hw + 0.15], [h + 0.01, y0, hw - 0.15], [h + 0.01, y1, hw - 0.15], [h + 0.01, y1, -hw + 0.15], [0, 1, 0]); // prettier-ignore
  for (const z of [hw - 0.03, -hw + 0.03]) b.quad([h - 0.2, y0, z], [h - 1.2, y0, z], [h - 1.2, y1, z], [h - 0.2, y1, z], [h, 1, 0]); // prettier-ignore
  discs(b, [h - 0.95, -h + 1.6], 0.48, hw - 0.02);
  panes(b, h, hw, 0.62, 0.12);
  return b.build(L, H, W);
}

/** For what has no model of its own, and in the x-ray view: a long box with a window band under the roof. */
export function boxShape(): THREE.BufferGeometry {
  return mergeGeometries([
    box(-0.5, 0.5, 0.0, 0.12, 0.96, 0.18),
    box(-0.5, 0.5, 0.12, 0.55, 1, 1),
    box(-0.49, 0.49, 0.55, 0.86, 0.98, 0.3),
    box(-0.5, 0.5, 0.86, 1, 1, 1),
  ])!;
}

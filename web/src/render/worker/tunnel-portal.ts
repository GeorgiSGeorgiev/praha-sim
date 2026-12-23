// Tunnel portals in 3D: where a road or track enters a tunnel (line ends flagged by pack/lines.py,
// neighbouring mouths merged into one portal), a stone headwall with a real arched opening stands
// across the cutting and reaches up to the hillside above the tunnel; wing walls run back along the
// cutting; behind the opening a short vaulted tube goes into the hill and ends in a black back. The tunnel's own
// path (under the ground, with heights) is packed as line kind 2 or 3 for the vehicles of later
// milestones; it is not drawn.
import type { Mesh, RGB } from './ribbon-mesh';

const STONE: RGB = [138, 132, 120];
const STONE_DARK: RGB = [104, 99, 90];
const TUBE: RGB = [46, 44, 42];
const TUBE_DEEP: RGB = [10, 10, 12];
const WALL_T = 0.9; // headwall thickness
const SIDE_M = 1.2; // headwall beyond the opening on each side
const ABOVE_M = 0.3; // headwall above the hillside over the tube
const COVER_M = 2.0; // ground over the crown behind the headwall (pack/portals.py COVER_M)
// an underpass (the ground just inside lies clearly under crown + cover: a street, no hill) fits its
// opening under that ground less a slab, never below minH; the headwall's top is the street (pack/portals.py
// Portal.crown). The Těšnov tram underpass stood as a 9 m wall over the junction (user 2026-12-08)
const DECK_M = 0.8;
const UNDER_M = 1.0; // the ground inside this much under crown + cover makes an underpass
// depth of the drawn tube (walls, vault and floor), closed by a dark plug. The terrain inside it, between
// the track and the crown, is dropped by the ground shader (tiles/portal-mask.ts PORTAL_TUBE_M, keep
// equal): before, the 10 m terrain grid sloped up through the tube and grass showed in the arch.
// The hill over the tube starts right behind the headwall: a terrain step runs along its back
// (pack/steps.py from_portals), so the earth cap that closed the gap before is gone (2026-12-04)
const TUBE_M = 14;
// the inside is drawn only this deep and closed there by a black back: nothing behind it (the terrace
// behind the headwall, a terrain cell sloping through the tube, a wall) shows in the opening, at any
// terrain LOD and beyond the ground shader's masked portals (user 2026-12-08: "entrances black")
const INNER_M = 0.15; // inside the headwall: ground and paths draped over the tube slope down behind it
const FLOOR: RGB = [52, 52, 54];
const RAIL_W = 0.1; // rail head width (ribbon-details.ts RAIL_W)
const RAIL_COL: RGB[] = [
  [96, 96, 100],
  [64, 64, 66],
  [40, 40, 42],
  [24, 24, 26],
];
const WING_M = 6; // short wing walls holding the cutting's slopes
const WING_SPLAY = 0.2; // sideways per metre back
const ARCH_SEG = 8;

type V = [number, number, number];

/** A track into the tube: offset right of the portal centre, half gauge, rail top above the floor. */
export interface TubeTrack {
  u: number;
  half: number;
  top: number;
}

/** A quad wound to face `n` (single-sided material), with flat normal n. */
function quad(m: Mesh, a: V, b: V, c: V, d: V, n: V, col: RGB): void {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const cx = uy * vz - uz * vy;
  const cy = uz * vx - ux * vz;
  const cz = ux * vy - uy * vx;
  const flip = cx * n[0] + cy * n[1] + cz * n[2] < 0;
  const v0 = m.v;
  for (const p of [a, b, c, d]) m.vert(p[0], p[1], p[2], n[0], n[1], n[2], col);
  if (flip) {
    m.idx.push3(v0, v0 + 2, v0 + 1);
    m.idx.push3(v0, v0 + 3, v0 + 2);
  } else {
    m.idx.push3(v0, v0 + 1, v0 + 2);
    m.idx.push3(v0, v0 + 2, v0 + 3);
  }
}

/**
 * A portal at (px, py, pz) on the road or track surface, (dx, dz) the unit direction into the tunnel,
 * an opening w wide and h high at the crown, and `hill` the ground height over the tunnel just inside.
 */
export function tunnelPortal(
  m: Mesh,
  px: number,
  py: number,
  pz: number,
  dx: number,
  dz: number,
  w: number,
  h: number,
  hill: number,
  tracks: TubeTrack[] = [],
  minH = h,
): void {
  const rx = -dz; // right of the approach, looking into the tunnel
  const rz = dx;
  const at = (u: number, along: number, y: number): V => [
    px + rx * u + dx * along,
    y,
    pz + rz * u + dz * along,
  ];
  const half = w / 2;
  const under = hill < py + h + COVER_M - UNDER_M;
  const open = under ? Math.min(h, Math.max(minH, hill - DECK_M - py)) : h;
  const spring = py + open * 0.62; // the arch springs here; a half ellipse up to the crown
  const crown = py + open;
  // the headwall meets the hill raised over the tube (pack/portals.py): crown plus the cover
  const top = Math.max(hill + ABOVE_M, crown + (under ? DECK_M : COVER_M));
  const foot = py - 1.5;
  const outer = half + SIDE_M;
  const front: V = [-dx, 0, -dz];
  const back: V = [dx, 0, dz];
  const up: V = [0, 1, 0];
  // the opening's outline from the left springing over the crown to the right springing
  const arch: [number, number][] = [];
  for (let i = 0; i <= ARCH_SEG; i++) {
    const t = Math.PI * (1 - i / ARCH_SEG);
    arch.push([half * Math.cos(t), spring + (crown - spring) * Math.sin(t)]);
  }
  // headwall front face around the opening: two piers, and vertical strips above the arch
  for (const f of [0, WALL_T]) {
    const n = f === 0 ? front : back;
    quad(m, at(-outer, f, foot), at(-half, f, foot), at(-half, f, top), at(-outer, f, top), n, STONE);
    quad(m, at(half, f, foot), at(outer, f, foot), at(outer, f, top), at(half, f, top), n, STONE);
    for (let i = 0; i < ARCH_SEG; i++) {
      const [u0, y0] = arch[i]!;
      const [u1, y1] = arch[i + 1]!;
      quad(m, at(u0, f, y0), at(u1, f, y1), at(u1, f, top), at(u0, f, top), n, STONE);
    }
  }
  // its top and ends
  quad(
    m,
    at(-outer, 0, top),
    at(outer, 0, top),
    at(outer, WALL_T, top),
    at(-outer, WALL_T, top),
    up,
    STONE_DARK,
  );
  for (const u of [-outer, outer])
    quad(
      m,
      at(u, 0, foot),
      at(u, WALL_T, foot),
      at(u, WALL_T, top),
      at(u, 0, top),
      [rx * Math.sign(u), 0, rz * Math.sign(u)],
      STONE,
    );
  // a coping band on the face, a hand's width proud
  quad(
    m,
    at(-outer - 0.1, -0.12, top - 0.5),
    at(outer + 0.1, -0.12, top - 0.5),
    at(outer + 0.1, -0.12, top),
    at(-outer - 0.1, -0.12, top),
    front,
    STONE_DARK,
  );
  // the tube: side walls and the vault, facing inwards, darkening with depth
  const steps = 3;
  for (let k = 0; k < steps; k++) {
    const a0 = (INNER_M * k) / steps;
    const a1 = (INNER_M * (k + 1)) / steps;
    const col: RGB = k === 0 ? TUBE : k === 1 ? [34, 33, 32] : k === 2 ? [22, 22, 22] : TUBE_DEEP;
    // the floor: the road or track bed going in (the terrain there is dropped)
    quad(
      m,
      at(-half, a0, py + 0.06),
      at(half, a0, py + 0.06),
      at(half, a1, py + 0.06),
      at(-half, a1, py + 0.06),
      up,
      k === 0 ? FLOOR : k === 1 ? [36, 36, 37] : TUBE_DEEP,
    );
    // level rails on the floor (the graded track runs level into the mouth, pack/grading.py)
    const rc = RAIL_COL[Math.min(k, RAIL_COL.length - 1)]!;
    for (const t of tracks) {
      for (const g of [-t.half, t.half]) {
        const u = t.u + g;
        if (Math.abs(u) > half - 0.3) continue;
        const ry = py + t.top;
        quad(
          m,
          at(u - RAIL_W / 2, a0, ry),
          at(u + RAIL_W / 2, a0, ry),
          at(u + RAIL_W / 2, a1, ry),
          at(u - RAIL_W / 2, a1, ry),
          up,
          rc,
        );
      }
    }
    quad(
      m,
      at(-half, a0, py - 0.2),
      at(-half, a1, py - 0.2),
      at(-half, a1, spring),
      at(-half, a0, spring),
      [rx, 0, rz],
      col,
    );
    quad(
      m,
      at(half, a0, py - 0.2),
      at(half, a1, py - 0.2),
      at(half, a1, spring),
      at(half, a0, spring),
      [-rx, 0, -rz],
      col,
    );
    for (let i = 0; i < ARCH_SEG; i++) {
      const [u0, y0] = arch[i]!;
      const [u1, y1] = arch[i + 1]!;
      const mu = (u0 + u1) / 2;
      const my = (y0 + y1) / 2 - spring;
      const nl = Math.hypot(mu, my) || 1;
      quad(
        m,
        at(u0, a0, y0),
        at(u1, a0, y1),
        at(u1, a1, y1),
        at(u0, a1, y0),
        [(-rx * mu) / nl, -my / nl, (-rz * mu) / nl],
        col,
      );
    }
  }
  // the black back: piers up to the springing, then strips under the arch
  quad(
    m,
    at(-half, INNER_M, py - 0.2),
    at(half, INNER_M, py - 0.2),
    at(half, INNER_M, spring),
    at(-half, INNER_M, spring),
    front,
    TUBE_DEEP,
  );
  for (let i = 0; i < ARCH_SEG; i++) {
    const [u0, y0] = arch[i]!;
    const [u1, y1] = arch[i + 1]!;
    quad(
      m,
      at(u0, INNER_M, spring),
      at(u1, INNER_M, spring),
      at(u1, INNER_M, y1),
      at(u0, INNER_M, y0),
      front,
      TUBE_DEEP,
    );
  }
  // the tube's outside: a roof slab just over the crown and walls on both sides and at its end, so
  // where the ground over the tube is lower than the crown (the terrain there is dropped) it reads as
  // a covered passage running from the headwall into the hill; under a real hill it stays buried
  const roofY = crown + 0.35;
  const sideU = half + 0.6;
  quad(
    m,
    at(-sideU, WALL_T, roofY),
    at(sideU, WALL_T, roofY),
    at(sideU, TUBE_M, roofY),
    at(-sideU, TUBE_M, roofY),
    up,
    STONE_DARK,
  );
  for (const side of [-1, 1])
    quad(
      m,
      at(side * sideU, WALL_T, foot),
      at(side * sideU, TUBE_M, foot),
      at(side * sideU, TUBE_M, roofY),
      at(side * sideU, WALL_T, roofY),
      [rx * side, 0, rz * side],
      STONE,
    );
  quad(
    m,
    at(-sideU, TUBE_M, foot),
    at(sideU, TUBE_M, foot),
    at(sideU, TUBE_M, roofY),
    at(-sideU, TUBE_M, roofY),
    back,
    STONE,
  );
  // wing walls back along the cutting, falling from the headwall top to the approach
  for (const side of [-1, 1]) {
    const u0 = side * outer;
    const u1 = side * (outer + WING_M * WING_SPLAY);
    const n: V = [rx * -side, 0, rz * -side];
    quad(m, at(u0, 0, foot), at(u1, -WING_M, foot), at(u1, -WING_M, py + 1), at(u0, 0, top), n, STONE);
    // its outer face and its end: from the bank one looked through the wall (user 2026-12-23)
    const o0 = u0 + side * 0.6;
    const o1 = u1 + side * 0.6;
    const out: V = [rx * side, 0, rz * side];
    quad(m, at(o0, 0, foot), at(o1, -WING_M, foot), at(o1, -WING_M, py + 1), at(o0, 0, top), out, STONE);
    quad(
      m,
      at(u1, -WING_M, foot),
      at(o1, -WING_M, foot),
      at(o1, -WING_M, py + 1),
      at(u1, -WING_M, py + 1),
      front,
      STONE,
    );
    quad(m, at(u0, 0, foot), at(o0, 0, foot), at(o0, 0, top), at(u0, 0, top), back, STONE);
    quad(
      m,
      at(u0, 0, top),
      at(u1, -WING_M, py + 1),
      at(u1 + side * 0.6, -WING_M, py + 1),
      at(u0 + side * 0.6, 0, top),
      up,
      STONE_DARK,
    );
  }
}

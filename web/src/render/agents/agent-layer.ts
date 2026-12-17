// Agents on screen, in three levels that cross-fade by distance with the same id (blend.ts dither
// ranges, render/fade.ts noise), so nothing pops:
// - near: detailed models (Prague cars, PID buses and trams, metro, trains; people with clothes,
//   hair and accessories);
// - far vehicles: simple boxes in their colours (cabin, window band), out to the draw distance;
// - far people: point sprites.
// Underground agents (metro, tunnels) are drawn only in the x-ray view, as see-through ghosts.
import * as THREE from 'three';
import { drapeLift } from '../surface';
import { FLAG_DRAPE, FLAG_PARKED, FLAG_UNDERGROUND, POSE_MASK, POSE_SHIFT } from '../../sim/protocol';

/** A parked car takes the ground this far towards the road (m): the kerb, not a wall beside it. */
const PARK_SAMPLE_M = 1.8;
import { isPedKind, isSignalKind, KIND, KIND_LOOK, kindLook } from '../../sim/kinds';
import { distancePresence, modelShare } from './blend';
import { AgentCull } from './cull';
import type { SimClient } from './sim-client';
import { LIGHTS_OFF, ModelBatch, MOUTH_CLIP_M, RANGE_DECL } from './batch';
import { MOUTHS } from '../tiles/portal-mask';

/** An underground agent this far outside a mouth is still drawn (the sim may flag it a segment early). */
const MOUTH_OUT_M = 40;

/**
 * (x, z) lies near a tunnel mouth: up to MOUTH_OUT_M outside it, or less than a body length `len` (at
 * most MOUTH_CLIP_M) inside, where the agent shader clips it at the headwall (batch.ts MOUTH_CLIP).
 * Every mouth of the area counts (MOUTHS), not just the 8 masked nearest the camera target.
 */
function inMouth(x: number, z: number, len: number): boolean {
  const M = MOUTHS.a;
  const inside = Math.min(MOUTH_CLIP_M, len + 2);
  for (let i = 0; i < MOUTHS.n; i++) {
    const o = i * 5;
    const rx = x - M[o]!;
    const rz = z - M[o + 1]!;
    const along = rx * M[o + 2]! + rz * M[o + 3]!;
    if (along < -MOUTH_OUT_M || along > inside) continue;
    if (Math.abs(rz * M[o + 2]! - rx * M[o + 3]!) < M[o + 4]! + 2) return true;
  }
  return false;
}

/**
 * A vehicle with a height of its own (a bridge deck, a ramp) at most this far under the drawn street
 * stands on the street: between a deck's last vertex and the first street vertex the path is a
 * straight line, which ran under the drawn bridgehead (user 2026-12-09). Deeper is a tunnel or the
 * river under a deck.
 */
const DIP_MAX_M = 2.5;
/**
 * Agents are drawn only within this of the view frustum (m): the margin covers a body reaching into
 * view and a shadow cast into it by a low sun (a 3.5 m truck at 5° throws one ~40 m long).
 */
const CULL_MARGIN_M = 45;
import { boxShape, carBoxShape, transitBoxShape, transitLiveries } from './shapes';
import { t3Shape, tram52Shape } from './tram-shapes';
import { ACC_DOG, ACC_PRAM, personShape } from './person-shape';
import { pedLook } from './ped-look';
import {
  busShape,
  carShape,
  ferryShape,
  funicularShape,
  metroShape,
  OPT_CAB_FRONT,
  OPT_BODY_FRONT,
  OPT_BODY_REAR,
  OPT_CAB_REAR,
  OPT_PANTO,
  OPT_POLES,
  OPT_TAXI,
  trainShape,
  tramShape,
  vanShape,
} from './vehicle-shapes';
import {
  ambulanceParts,
  lightTruckShape,
  OPT_AMBULANCE,
  OPT_BEACON,
  OPT_BLADE,
  OPT_CARGO,
  OPT_COMPACTOR,
  OPT_FLATBED,
  OPT_GRITTER,
  OPT_POLICE,
  policeParts,
  rigidShape,
  sweeperShape,
  tractorShape,
  trailerShape,
} from './service-shapes';
import {
  carSignalShape,
  pedSignalShape,
  SIG_AMBER,
  SIG_GO,
  SIG_GREEN,
  SIG_RED,
  SIG_STOP,
  tramSignalShape,
} from './signal-shapes';

/** Common car paint colours (linear RGB): white, black, greys, silver, dark blue, red, beige. */
const CAR_COLORS = (() => {
  const out = new Float32Array(8 * 3);
  const c = new THREE.Color();
  [0xe9e9e6, 0x1d1f22, 0x6d7177, 0xb4b8bc, 0x9aa0a6, 0x24345a, 0x8c1f1f, 0xc9bfa6].forEach((hex, i) => {
    c.setHex(hex);
    out.set([c.r, c.g, c.b], i * 3);
  });
  return out;
})();

/** Kinds painted from CAR_COLORS by id (cars, taxis' bodies, lorry cabs and trailer rails). */
const PAINTED = (() => {
  const p = new Uint8Array(256);
  for (const k of [KIND.car, KIND.taxi, KIND.truck, KIND.truck35, KIND.truck18, KIND.tractor, KIND.trailer])
    p[k] = 1;
  return p;
})();

export interface AgentLayerOptions {
  /** Agents dissolve out towards this camera distance (m). */
  draw: number;
  /** People: models nearer than this, sprites beyond (m). Vehicles: detailed models nearer than
   * DETAIL_SHARE of it, boxes beyond. */
  modelDist: number;
}

/** Detailed vehicles nearer than this share of the model distance. */
const DETAIL_SHARE = 0.6;
const DETAIL_BAND = 25;
/** Both ends of a middle rail section are coupled (body to the bellows). */
const BODY_BOTH = OPT_BODY_FRONT | OPT_BODY_REAR;

type DetailKey =
  | 'car'
  | 'van'
  | 'rigid'
  | 'truck35'
  | 'tractor'
  | 'trailer'
  | 'sweeper'
  | 'bus'
  | 'tram'
  | 't3'
  | 't52'
  | 'metro'
  | 'train'
  | 'funicular'
  | 'ferry'
  | 'sigCar'
  | 'sigTram'
  | 'sigPed';

export class AgentLayer {
  /** Far boxes: vans, trucks, the ferry. */
  readonly models: ModelBatch;
  /** Far boxes of transit vehicles, in their liveries (the bands of the near models). */
  readonly transit: ModelBatch;
  /** Per kind: livery bits of the far transit box (0 = a plain far box). */
  private readonly farLivery = transitLiveries();
  /** Far boxes: cars and taxis (body and cabin). */
  readonly cars: ModelBatch;
  /** Near detailed vehicles, one batch per model. */
  readonly detail: Record<DetailKey, ModelBatch>;
  private readonly detailList: ModelBatch[];
  /** Per kind: its detail batch (or null) and the optional parts it shows. */
  private readonly kindDetail: (ModelBatch | null)[] = [];
  private readonly kindMask = new Float32Array(256);
  /** People (pose-animated). */
  readonly peds: ModelBatch;
  /** Dogs and prams of the people who have one (a small batch beside the people). */
  readonly companions: ModelBatch;
  private readonly companionCap: number;
  /** Underground vehicles in the x-ray view, see-through, drawn through the ground. */
  readonly under: ModelBatch;
  readonly points: THREE.Points;
  private readonly pPos: THREE.BufferAttribute;
  private readonly pCol: THREE.BufferAttribute;
  private readonly pRange: THREE.BufferAttribute;
  private readonly pSize: THREE.BufferAttribute;
  private readonly pAttrs: THREE.BufferAttribute[];
  private readonly uScale = { value: 1 };
  private readonly colors: Float32Array;
  private readonly ped = pedLook();
  /** Agent seconds for the walk cycle (stands still while the clock is paused). */
  private walkT = 0;
  /** Agents drawn this frame (models + sprites), for stats. */
  drawn = 0;
  xray = false;

  constructor(
    capacity: number,
    private readonly opts: AgentLayerOptions,
  ) {
    this.models = new ModelBatch(capacity, 'agents', boxShape());
    this.cars = new ModelBatch(capacity, 'agents-cars', carBoxShape());
    this.transit = new ModelBatch(Math.min(capacity, 4096), 'agents-transit', transitBoxShape());
    this.under = new ModelBatch(capacity, 'agents-underground', boxShape(), { xray: true });
    const ped = KIND_LOOK[KIND.ped]!;
    this.peds = new ModelBatch(capacity, 'agents-peds', personShape(ped.length, ped.width), { poses: true });
    this.companionCap = Math.max(64, Math.ceil(capacity / 4));
    this.companions = new ModelBatch(
      this.companionCap,
      'agents-companions',
      personShape(ped.length, ped.width, true),
    );
    const L = (k: number) => KIND_LOOK[k]!;
    const cap = Math.min(capacity, 4096);
    this.detail = {
      car: new ModelBatch(cap, 'agents-d-car', carShape(L(KIND.car), policeParts)),
      van: new ModelBatch(cap, 'agents-d-van', vanShape(L(KIND.van), ambulanceParts)),
      rigid: new ModelBatch(cap, 'agents-d-rigid', rigidShape()),
      truck35: new ModelBatch(cap, 'agents-d-truck35', lightTruckShape(L(KIND.truck35))),
      tractor: new ModelBatch(cap, 'agents-d-tractor', tractorShape(L(KIND.tractor))),
      trailer: new ModelBatch(cap, 'agents-d-trailer', trailerShape(L(KIND.trailer))),
      sweeper: new ModelBatch(cap, 'agents-d-sweeper', sweeperShape(L(KIND.sweeper))),
      bus: new ModelBatch(cap, 'agents-d-bus', busShape(L(KIND.bus))),
      tram: new ModelBatch(cap, 'agents-d-tram', tramShape(L(KIND.tram))),
      t3: new ModelBatch(cap, 'agents-d-t3', t3Shape(L(KIND.tramT3))),
      t52: new ModelBatch(cap, 'agents-d-t52', tram52Shape(L(KIND.tram52))),
      metro: new ModelBatch(cap, 'agents-d-metro', metroShape(L(KIND.metro))),
      train: new ModelBatch(cap, 'agents-d-train', trainShape(L(KIND.train))),
      funicular: new ModelBatch(cap, 'agents-d-funicular', funicularShape(L(KIND.funicular))),
      ferry: new ModelBatch(cap, 'agents-d-ferry', ferryShape(L(KIND.ferry))),
      sigCar: new ModelBatch(cap, 'agents-d-sig-car', carSignalShape(L(KIND.sigCarRed))),
      sigTram: new ModelBatch(cap, 'agents-d-sig-tram', tramSignalShape(L(KIND.sigTramStop))),
      sigPed: new ModelBatch(cap, 'agents-d-sig-ped', pedSignalShape(L(KIND.sigPedRed))),
    };
    this.detailList = Object.values(this.detail);
    const D = this.detail;
    const set = (k: number, b: ModelBatch, mask = 0) => {
      this.kindDetail[k] = b;
      this.kindMask[k] = mask;
    };
    set(KIND.sigCarRed, D.sigCar, SIG_RED);
    set(KIND.sigCarAmber, D.sigCar, SIG_AMBER);
    set(KIND.sigCarGreen, D.sigCar, SIG_GREEN);
    set(KIND.sigTramStop, D.sigTram, SIG_STOP);
    set(KIND.sigTramGo, D.sigTram, SIG_GO);
    set(KIND.sigPedRed, D.sigPed, SIG_RED);
    set(KIND.sigPedGreen, D.sigPed, SIG_GO);
    set(KIND.car, D.car);
    set(KIND.taxi, D.car, OPT_TAXI);
    set(KIND.van, D.van);
    set(KIND.police, D.car, OPT_POLICE);
    set(KIND.ambulance, D.van, OPT_AMBULANCE);
    set(KIND.truck, D.rigid, OPT_CARGO);
    set(KIND.truck18, D.rigid, OPT_CARGO);
    set(KIND.garbage, D.rigid, OPT_COMPACTOR | OPT_BEACON);
    set(KIND.gritter, D.rigid, OPT_GRITTER | OPT_BLADE | OPT_BEACON);
    set(KIND.tow, D.rigid, OPT_FLATBED | OPT_BEACON);
    set(KIND.truck35, D.truck35);
    set(KIND.tractor, D.tractor);
    set(KIND.trailer, D.trailer);
    set(KIND.sweeper, D.sweeper);
    set(KIND.bus, D.bus);
    set(KIND.trolleybus, D.bus, OPT_POLES);
    set(KIND.tram, D.tram, OPT_PANTO | BODY_BOTH);
    set(KIND.tramHead, D.tram, OPT_CAB_FRONT | OPT_BODY_REAR);
    set(KIND.tramTail, D.tram, OPT_CAB_REAR | OPT_BODY_FRONT);
    set(KIND.tramT3, D.t3, OPT_CAB_FRONT | OPT_CAB_REAR | OPT_PANTO);
    set(KIND.tram52Head, D.t52, OPT_CAB_FRONT | OPT_PANTO | OPT_BODY_REAR);
    set(KIND.tram52, D.t52, BODY_BOTH);
    set(KIND.tram52Tail, D.t52, OPT_CAB_REAR | OPT_BODY_FRONT);
    set(KIND.train, D.train, OPT_PANTO | BODY_BOTH);
    set(KIND.trainHead, D.train, OPT_CAB_FRONT | OPT_BODY_REAR);
    set(KIND.trainTail, D.train, OPT_CAB_REAR | OPT_BODY_FRONT);
    set(KIND.metro, D.metro, OPT_CAB_FRONT | OPT_CAB_REAR);
    for (let line = 0; line < 3; line++) {
      set(KIND.metroA + 3 * line, D.metro, OPT_CAB_FRONT | OPT_BODY_REAR);
      set(KIND.metroA + 3 * line + 1, D.metro, BODY_BOTH);
      set(KIND.metroA + 3 * line + 2, D.metro, OPT_CAB_REAR | OPT_BODY_FRONT);
    }
    set(KIND.funicular, D.funicular, OPT_CAB_FRONT | OPT_CAB_REAR);
    set(KIND.ferry, D.ferry);

    const pg = new THREE.BufferGeometry();
    this.pPos = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.pCol = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.pRange = new THREE.BufferAttribute(new Float32Array(capacity * 2), 2).setUsage(
      THREE.DynamicDrawUsage,
    );
    this.pSize = new THREE.BufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    pg.setAttribute('position', this.pPos);
    pg.setAttribute('color', this.pCol);
    pg.setAttribute('aRange', this.pRange);
    pg.setAttribute('aSize', this.pSize);
    this.pAttrs = [this.pPos, this.pCol, this.pRange, this.pSize];
    pg.setDrawRange(0, 0);
    const pm = new THREE.ShaderMaterial({
      uniforms: { uScale: this.uScale },
      vertexShader: /* glsl */ `
        uniform float uScale;
        attribute vec3 color;
        attribute vec2 aRange;
        attribute float aSize;
        varying vec3 vColor;
        varying vec2 vRange;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(aSize * uScale / -mv.z, 1.5);
          vColor = color;
          vRange = aRange;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        ${RANGE_DECL}
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          if (dot(c, c) > 0.25 || rangeDiscard()) discard;
          gl_FragColor = vec4(vColor, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(pg, pm);
    this.points.frustumCulled = false;
    this.points.name = 'agent-sprites';

    // linear colours per kind (instance colours are linear)
    this.colors = new Float32Array(256 * 3);
    const c = new THREE.Color();
    for (const [k, l] of Object.entries(KIND_LOOK)) {
      c.setHex(l.color);
      this.colors.set([c.r, c.g, c.b], Number(k) * 3);
    }
  }

  /** All meshes, for the scene and for shader pre-compilation. */
  objects(): THREE.Object3D[] {
    return [
      this.models.mesh,
      this.transit.mesh,
      this.cars.mesh,
      this.peds.mesh,
      this.companions.mesh,
      this.under.mesh,
      ...this.detailList.map((b) => b.mesh),
      this.points,
    ];
  }

  /**
   * Fill the instances from the client's interpolated slots (allocation-free). `ground(x, z)`: the
   * drawn terrain height (NaN where no tile is loaded) for draped agents. `agentDt`: agent seconds
   * since the last frame (0 while paused), for the walk cycle.
   */
  private readonly cull = new AgentCull();

  update(
    sim: SimClient,
    camera: THREE.PerspectiveCamera,
    viewportHeight: number,
    ground: (x: number, z: number) => number,
    /** Global presence (fades around jumps). */
    global = 1,
    agentDt = 0,
  ): void {
    this.uScale.value = viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    this.models.n = 0;
    this.transit.n = 0;
    this.cars.n = 0;
    this.under.n = 0;
    this.peds.n = 0;
    this.companions.n = 0;
    for (let i = 0; i < this.detailList.length; i++) this.detailList[i]!.n = 0;
    this.walkT = (this.walkT + agentDt) % 3600;
    this.peds.uTime.value = this.walkT;
    const pp = this.pPos.array as Float32Array;
    const pc = this.pCol.array as Float32Array;
    const pr = this.pRange.array as Float32Array;
    const ps = this.pSize.array as Float32Array;
    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;
    const { draw, modelDist } = this.opts;
    const detailDist = modelDist * DETAIL_SHARE;
    const P = this.ped;
    const cull = this.cull;
    cull.set(camera);
    let np = 0;
    for (let s = 0; s < sim.n; s++) {
      if (!sim.id[s]) continue;
      // underground: only in the x-ray view, or in a tunnel's mouth (its outside part still shows and
      // the shader clips the rest, batch.ts MOUTH_CLIP)
      let under = (sim.flags[s]! & FLAG_UNDERGROUND) !== 0;
      if (under && !this.xray) {
        if (!inMouth(sim.pos[s * 4]!, sim.pos[s * 4 + 2]!, kindLook(sim.kind[s]!).length)) continue;
        under = false;
      }
      const o = s * 4;
      const x = sim.pos[o]!;
      const z = sim.pos[o + 2]!;
      if (Math.abs(x - cx) > draw || Math.abs(z - cz) > draw) continue;
      if (!cull.near(x, z, CULL_MARGIN_M)) continue;
      const fl = sim.flags[s]!;
      let y = sim.pos[o + 1]!;
      if (fl & FLAG_DRAPE) {
        // a car parked on the right kerb stands on the carriageway's height, sampled towards the road:
        // a retaining wall or a bank right beside the kerb put it on the wall's top (user, 2026-12-04)
        const hh = sim.pos[o + 3]!;
        y =
          (fl & FLAG_PARKED
            ? ground(x + PARK_SAMPLE_M * Math.sin(hh), z - PARK_SAMPLE_M * Math.cos(hh))
            : ground(x, z)) + drapeLift(sim.kind[s]!);
      } else if (!under) {
        const g = ground(x, z) + drapeLift(sim.kind[s]!);
        if (g > y && g - y < DIP_MAX_M) y = g;
      }
      if (Number.isNaN(y)) continue;
      const dx = x - cx;
      const dy = y - cy;
      const dz = z - cz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= draw * draw) continue;
      const d = Math.sqrt(d2);
      const f = sim.presence[s]! * distancePresence(d, draw) * global;
      if (f <= 0.001) continue;
      const k = sim.kind[s]!;
      const look = kindLook(k);
      const h = sim.pos[o + 3]!;
      const id = sim.id[s]!;
      if (under) {
        this.under.push(look, x, y, z, h, this.colors, k, 0, f);
        continue;
      }
      if (isPedKind(k)) {
        const fm = f * modelShare(d, modelDist);
        if (fm > 0.001) {
          const a = k - KIND.ped;
          const mask = P.mask(a, id);
          this.peds.push(look, x, y, z, h, P.top(a), P.topIndex(a, id), 0, fm, mask);
          if (mask & (ACC_DOG | ACC_PRAM) && this.companions.n < this.companionCap)
            this.companions.push(look, x, y, z, h, P.top(a), 0, 0, fm, mask);
          this.peds.setPose(
            (sim.flags[s]! & POSE_MASK) >> POSE_SHIFT,
            (id % 97) * 0.37,
            a === 4 ? 11 : 6.5 + (id % 7) * 0.15,
            P.trousers(a),
            P.trousersIndex(a, id),
          );
        }
        if (f - fm > 0.001) {
          pp[np * 3] = x;
          pp[np * 3 + 1] = y + look.height * 0.6;
          pp[np * 3 + 2] = z;
          const col = P.top(k - KIND.ped);
          const ci = P.topIndex(k - KIND.ped, id);
          pc[np * 3] = col[ci * 3]!;
          pc[np * 3 + 1] = col[ci * 3 + 1]!;
          pc[np * 3 + 2] = col[ci * 3 + 2]!;
          pr[np * 2] = fm;
          pr[np * 2 + 1] = f >= 0.999 ? 1 : f;
          ps[np] = look.sprite;
          np++;
        }
        continue;
      }
      // vehicles: detailed near, boxes out to the draw distance (no sprites)
      // cars and the cabs of lorries in common paint colours; far boxes of lorries in their body colour
      const paint = PAINTED[k] === 1;
      const colors = paint ? CAR_COLORS : this.colors;
      const ci = paint ? id & 7 : k;
      const det = this.kindDetail[k];
      const fd = det ? f * modelShare(d, detailDist, DETAIL_BAND) : 0;
      // a parked car's lamps are off
      const lit = fl & FLAG_PARKED ? LIGHTS_OFF : 0;
      if (det && fd > 0.001) det.push(look, x, y, z, h, colors, ci, 0, fd, this.kindMask[k]! | lit);
      if (f - fd > 0.001 && !isSignalKind(k)) {
        const liv = this.farLivery[k]!;
        if (liv) this.transit.push(look, x, y, z, h, colors, ci, fd, f, liv);
        else if (k === KIND.car || k === KIND.taxi) this.cars.push(look, x, y, z, h, colors, ci, fd, f, lit);
        else this.models.push(look, x, y, z, h, this.colors, k, fd, f, lit);
      }
    }
    this.models.commit();
    this.transit.commit();
    this.cars.commit();
    this.under.commit();
    this.peds.commit();
    this.companions.commit();
    let nd = 0;
    for (let i = 0; i < this.detailList.length; i++) {
      this.detailList[i]!.commit();
      nd += this.detailList[i]!.n;
    }
    this.points.geometry.setDrawRange(0, np);
    this.points.visible = np > 0;
    if (np) {
      for (let i = 0; i < this.pAttrs.length; i++) {
        const a = this.pAttrs[i]!;
        a.addUpdateRange(0, np * a.itemSize);
        a.needsUpdate = true;
      }
    }
    this.drawn = this.models.n + this.transit.n + this.cars.n + this.under.n + this.peds.n + nd + np;
  }

  dispose(): void {
    this.models.dispose();
    this.transit.dispose();
    this.cars.dispose();
    this.under.dispose();
    this.peds.dispose();
    this.companions.dispose();
    for (const b of this.detailList) b.dispose();
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}

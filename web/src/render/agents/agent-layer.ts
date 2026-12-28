// Agents on screen, in three levels that cross-fade by distance with the same id (blend.ts dither
// ranges, render/fade.ts noise), so nothing pops:
// - near: detailed models (Prague cars, PID buses and trams, metro, trains; people with clothes,
//   hair and accessories);
// - far vehicles: simple boxes in their colours (cabin, window band), out to the draw distance;
// - far people: point sprites.
// Underground agents (metro, tunnels) are drawn only in the x-ray view, as see-through ghosts.
import * as THREE from 'three';
import { Brushes } from './brushes';
import { SoftTop } from './soft-top';
import { shared } from '../materials';
import { drapeLift } from '../surface';
import {
  FLAG_BLINK_L,
  FLAG_BLINK_R,
  FLAG_DAMAGED,
  FLAG_JUMP,
  FLAG_WRECK,
  FLAG_DRAPE,
  FLAG_ON_GROUND,
  FLAG_PARKED,
  FLAG_UNDERGROUND,
  POSE_MASK,
  POSE_SHIFT,
} from '../../sim/protocol';

/** A parked car takes the ground this far towards the road (m): the kerb, not a wall beside it. */
const PARK_SAMPLE_M = 1.8;
import { isCarKind, isPedKind, isRiderKind, isSignalKind, KIND, KIND_LOOK, kindLook } from '../../sim/kinds';
import { distancePresence, modelShare } from './blend';
import { PeopleBatch } from './people-batch';
import { AgentCull } from './cull';
import type { SimClient } from './sim-client';
import { LadderMotion } from './ladder';
import {
  BLINK_CLOCK,
  BLINK_L,
  BLINK_R,
  DENT_F,
  DENT_R,
  DENT_LEFT,
  DENT_RIGHT,
  SHATTER,
  BENT,
  LIGHTS_DAY,
  LIGHTS_OFF,
  ModelBatch,
  MOUTH_CLIP_M,
  RANGE_DECL,
} from './batch';
import { onRamp } from '../tiles/open-cuts';
import { liftAt, MOUTHS } from '../tiles/portal-mask';
import { Gait, WALK_RATE } from './gait';
import { StepEase } from './step-ease';
import { onGround } from './on-ground';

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
import { detailBatches, type DetailKey } from './detail-batches';
import { ACC_DOG, ACC_GUITAR, ACC_PRAM } from './person-shape';
import { A_BUSKER, A_CYCLIST, A_DRUNK, A_MOTO, pedLook, A_JOGGER, A_POLICE } from './ped-look';
import { Companions, HOLDS_PRAM, SITS_LOW, SITS_STEP } from './companions';
import { HOLDS_UMBRELLA, Umbrellas } from './umbrellas';
import { POSE_RUN } from './person-pose';
import { POSE_PLAY, RIDER, Riders } from './riders';

/** Common car paint colours (linear RGB): white, black, greys, silver, dark blue, red, beige. */
const CAR_COLORS = (() => {
  const out = new Float32Array(9 * 3);
  const c = new THREE.Color();
  // the last: a car left in a flood (mud-stained, parked-flood.ts)
  [0xe9e9e6, 0x1d1f22, 0x6d7177, 0xb4b8bc, 0x9aa0a6, 0x24345a, 0x8c1f1f, 0xc9bfa6, 0x5a4a35].forEach(
    (hex, i) => {
      c.setHex(hex);
      out.set([c.r, c.g, c.b], i * 3);
    },
  );
  return out;
})();

/** CAR_COLORS index of a car damaged by a flood. */
const MUD = 8;

/** Kinds painted from CAR_COLORS by id (cars, taxis' bodies, lorry cabs and trailer rails). */
const PAINTED = (() => {
  const p = new Uint8Array(256);
  for (const k of [
    KIND.car,
    KIND.carSmall,
    KIND.suv,
    KIND.estate,
    KIND.saloon,
    KIND.taxi,
    KIND.truck,
    KIND.truck35,
    KIND.truck18,
    KIND.tractor,
    KIND.trailer,
  ])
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

export class AgentLayer {
  /** Far boxes: vans, trucks, the ferry. */
  readonly models: ModelBatch;
  readonly ladders: LadderMotion;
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
  private readonly kindDetail: (ModelBatch | null)[];
  private readonly kindMask: Float32Array;
  /** People (pose-animated). */
  readonly peds: PeopleBatch;
  /** Dogs, prams and guitars of the people who have one. */
  readonly companions: Companions;
  readonly umbrellas: Umbrellas;
  /** The brushes of the street sweepers. */
  readonly brushes = new Brushes();
  /** The roof of the open two-seaters. */
  readonly softTop = new SoftTop();
  /** Bicycles, motorcycles and who rides them. */
  readonly riders: Riders;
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
  private readonly ease: StepEase;
  private readonly gait: Gait;
  /** Agents drawn this frame (models + sprites), for stats. */
  drawn = 0;
  xray = false;

  constructor(
    capacity: number,
    private readonly opts: AgentLayerOptions,
  ) {
    this.models = new ModelBatch(capacity, 'agents', boxShape());
    this.ladders = new LadderMotion();
    this.ease = new StepEase(capacity);
    this.gait = new Gait(capacity);
    this.cars = new ModelBatch(capacity, 'agents-cars', carBoxShape());
    this.transit = new ModelBatch(Math.min(capacity, 4096), 'agents-transit', transitBoxShape());
    this.under = new ModelBatch(capacity, 'agents-underground', boxShape(), { xray: true });
    const ped = KIND_LOOK[KIND.ped]!;
    this.peds = new PeopleBatch(capacity, 'agents-peds', ped);
    const few = Math.max(64, Math.ceil(capacity / 4));
    this.companions = new Companions(few, capacity);
    this.umbrellas = new Umbrellas(few * 2, ped);
    this.riders = new Riders(capacity);
    const d = detailBatches(capacity);
    this.detail = d.detail;
    this.kindDetail = d.kindDetail;
    this.kindMask = d.kindMask;
    this.detailList = Object.values(this.detail);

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
      ...this.peds.meshes,
      ...this.companions.list.map((b) => b.mesh),
      ...this.brushes.list.map((b) => b.mesh),
      this.brushes.drops,
      this.softTop.batch.mesh,
      this.umbrellas.batch.mesh,
      this.riders.bikes.mesh,
      this.riders.motos.mesh,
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
    /** How much higher the street is drawn there (squares: 0); what drives keeps to the roads. */
    lift: (x: number, z: number) => number,
    /** Global presence (fades around jumps). */
    global = 1,
    agentDt = 0,
  ): void {
    this.uScale.value = viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    this.models.n = 0;
    this.transit.n = 0;
    this.cars.n = 0;
    this.under.n = 0;
    this.peds.clear();
    this.peds.eye.copy(camera.position);
    this.umbrellas.batch.n = 0;
    this.umbrellas.update(performance.now());
    this.riders.begin();
    for (let i = 0; i < this.detailList.length; i++) this.detailList[i]!.n = 0;
    this.walkT = (this.walkT + agentDt) % 3600;
    this.ladders.begin(agentDt);
    this.peds.uTime.value = this.walkT;
    this.companions.begin(this.walkT, agentDt);
    this.softTop.begin(agentDt);
    this.brushes.begin(agentDt, this.uScale.value, 1 - shared.uNight.value);
    BLINK_CLOCK.value = (performance.now() / 1000) % 3600;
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
    this.ease.next();
    for (let s = 0; s < sim.n; s++) {
      if (!sim.id[s]) continue;
      // underground: only in the x-ray view, or in a tunnel's mouth (its outside part still shows and
      // the shader clips the rest, batch.ts MOUTH_CLIP)
      let under = (sim.flags[s]! & FLAG_UNDERGROUND) !== 0;
      if (under && !this.xray) {
        const ax = sim.pos[s * 4]!;
        const az = sim.pos[s * 4 + 2]!;
        // (on the covered way behind a car park's ramp the street hides it: drawn on, seen through the mouth)
        if (!inMouth(ax, az, kindLook(sim.kind[s]!).length) && Number.isNaN(onRamp(ax, az))) continue;
        under = false;
      }
      const o = s * 4;
      const x = sim.pos[o]!;
      const z = sim.pos[o + 2]!;
      if (Math.abs(x - cx) > draw || Math.abs(z - cz) > draw) continue;
      if (!cull.near(x, z, CULL_MARGIN_M)) continue;
      const fl = sim.flags[s]!;
      let y = sim.pos[o + 1]!;
      const known = y;
      if (fl & FLAG_DRAPE) {
        // a car parked on the right kerb stands on the carriageway's height, sampled towards the road:
        // a retaining wall or a bank right beside the kerb put it on the wall's top (user, 2026-12-04)
        const hh = sim.pos[o + 3]!;
        const parked = (fl & FLAG_PARKED) !== 0;
        const gx = parked ? x + PARK_SAMPLE_M * Math.sin(hh) : x;
        const gz = parked ? z - PARK_SAMPLE_M * Math.cos(hh) : z;
        y =
          ground(gx, gz) +
          (parked || isPedKind(sim.kind[s]!) ? lift(gx, gz) : drapeLift(sim.kind[s]!)) +
          ((fl & FLAG_WRECK) === FLAG_WRECK && y < 10 ? y : 0);
        y = onGround(y, known);
      } else if (!under) {
        const g = ground(x, z) + drapeLift(sim.kind[s]!);
        if (g > y && g - y < DIP_MAX_M && Number.isNaN(onRamp(x, z))) y += (g - y) * liftAt(x, z);
      }
      if (Number.isNaN(y)) continue;
      if (!isPedKind(sim.kind[s]!)) y = this.ease.at(s, sim.id[s]!, x, y, z, agentDt);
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
      const rider = isRiderKind(k);
      if (rider || isPedKind(k)) {
        const fm = f * modelShare(d, modelDist);
        const traffic = k >= KIND.motorcycle;
        const a = traffic ? (k <= KIND.moped ? A_MOTO : A_CYCLIST) : k - KIND.ped;
        if (rider) {
          const R = this.riders;
          R.look(s, id, k, traffic || (fl & POSE_MASK) >> POSE_SHIFT === 2, x, z, agentDt);
          if (fm > 0.001 && this.peds.n < this.peds.capacity) {
            R.push(k, x, y, z, h, CAR_COLORS, (id >> 2) & 7, fm, traffic ? this.signals(fl) : LIGHTS_OFF);
            this.peds.push(RIDER, x, y, z, h, P.top(a), P.topIndex(a, id), 0, fm, P.mask(a, id));
            this.peds.setPose(R.pose, R.crank, 0, P.trousers(a), P.trousersIndex(a, id), R.style);
          }
        } else if (fm > 0.001) {
          // (a busker on the way to or from their pitch carries no guitar in the hands)
          const pose = (fl & POSE_MASK) >> POSE_SHIFT;
          const plays = a === A_BUSKER && pose === 1;
          const mask = P.mask(a, id) & (plays ? ~0 : ~ACC_GUITAR);
          const own = (mask & (ACC_DOG | ACC_PRAM | ACC_GUITAR)) !== 0;
          const pram = (mask & ACC_PRAM) !== 0;
          const face = own ? this.companions.heading(s, id, mask, x, z, h) : h;
          if (own) this.companions.put(s, id, mask, look, x, y, z, face, fm);
          // umbrellas over those who walk or stand (the police and joggers go without)
          const up =
            !plays && a !== A_POLICE && a !== A_JOGGER && !pram && pose < 2 ? this.umbrellas.open(id) : 0;
          if (up > 0) this.umbrellas.push(look, x, y, z, h, id, fm * up);
          const own97 = (id % 97) * 0.37;
          const rate = a === A_JOGGER ? 11 : WALK_RATE;
          const sits = this.gait.sits(s, id, pose === 2, agentDt);
          this.gait.at(s, id, x, z, pose === 0, rate, a === A_JOGGER ? 2.2 : 1, agentDt);
          const goes = pose < 2 && !plays && sits < 0.01;
          const step = this.gait.step[s]!;
          if (sits > 0.01 && fl & FLAG_ON_GROUND && fl & FLAG_DRAPE)
            this.companions.picnic(x, y, z, h, fm * sits);
          const runs = goes && a === A_JOGGER;
          const style = runs
            ? 1 - 0.75 * step
            : up > 0
              ? HOLDS_UMBRELLA
              : pram && pose < 2
                ? HOLDS_PRAM
                : sits > 0 && fl & FLAG_ON_GROUND
                  ? fl & FLAG_DRAPE
                    ? SITS_LOW
                    : SITS_STEP
                  : a === A_DRUNK
                    ? 1
                    : 0;
          this.peds.push(look, x, y, z, face, P.top(a), P.topIndex(a, id), 0, fm, mask);
          this.peds.setPose(
            plays
              ? POSE_PLAY
              : runs
                ? POSE_RUN
                : goes
                  ? 1 - step
                  : pose < 3 && !plays
                    ? 1 + Math.max(sits, 0.011)
                    : pose,
            goes ? this.gait.phase[s]! : own97,
            runs ? 0 : goes ? own97 : rate,
            P.trousers(a),
            P.trousersIndex(a, id),
            style,
          );
        }
        if (f - fm > 0.001) {
          pp[np * 3] = x;
          pp[np * 3 + 1] = y + look.height * 0.6;
          pp[np * 3 + 2] = z;
          const col = P.top(a);
          const ci = P.topIndex(a, id);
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
      const parked = (fl & FLAG_PARKED) !== 0;
      // a car left in a flood: mud-coloured (FLAG_DAMAGED, only with FLAG_PARKED)
      const ci = paint ? (parked && fl & FLAG_DAMAGED ? MUD : id & 7) : k;
      const det = this.kindDetail[k];
      const fd = det ? f * modelShare(d, detailDist, DETAIL_BAND) : 0;
      // a parked car's lamps are off, whoever is on the road has them on
      // (the blink bits mean something else on a parked car)
      // (on a ladder truck at work the blink bits are its ladder's motion: ladder.ts)
      const lit =
        k === KIND.ladderUp
          ? 0
          : parked
            ? LIGHTS_OFF
            : LIGHTS_DAY | this.signals(fl) | ((fl & FLAG_WRECK) === FLAG_WRECK ? this.dent(id, fl) : 0);
      if (k === KIND.ladderUp) this.ladders.move(id, fl);
      if (det && fd > 0.001) {
        det.push(look, x, y, z, h, colors, ci, 0, fd, this.kindMask[k]! | lit);
        if (k === KIND.roadster) this.softTop.put(look, x, y, z, h, this.colors, k, fd);
        if (k === KIND.sweeper) this.brushes.put(s, id, look, x, y, z, h, fd);
      }
      if (f - fd > 0.001 && !isSignalKind(k)) {
        const liv = this.farLivery[k]!;
        if (liv) this.transit.push(look, x, y, z, h, colors, ci, fd, f, liv);
        else if (isCarKind(k) || k === KIND.taxi) this.cars.push(look, x, y, z, h, colors, ci, fd, f, lit);
        else this.models.push(look, x, y, z, h, this.colors, k, fd, f, lit);
      }
    }
    this.models.commit();
    this.transit.commit();
    this.cars.commit();
    this.under.commit();
    this.peds.commit();
    this.companions.commit();
    this.brushes.commit();
    this.softTop.batch.commit();
    this.umbrellas.batch.commit();
    this.riders.commit();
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
    this.drawn =
      this.models.n +
      this.transit.n +
      this.cars.n +
      this.under.n +
      this.peds.n +
      nd +
      np +
      this.riders.bikes.n +
      this.riders.motos.n;
  }

  private signals(fl: number): number {
    return (fl & FLAG_BLINK_L ? BLINK_L : 0) | (fl & FLAG_BLINK_R ? BLINK_R : 0);
  }

  /** Agent ids of crashed cars hit at the back (few; the flag for it comes only at first). */
  private readonly rearHit = new Set<number>();
  private dent(id: number, fl: number): number {
    if (fl & FLAG_JUMP) this.rearHit.add(id);
    // (no two alike: another bend in the metal, panes that held or did not, a side that was scraped)
    const k = Math.imul(id, 2654435761) >>> 24;
    const side = k % 5 === 0 ? DENT_LEFT : k % 5 === 1 ? DENT_RIGHT : 0;
    return (this.rearHit.has(id) ? DENT_R : DENT_F) | (k % 3 ? SHATTER : 0) | BENT((k >> 3) & 3) | side;
  }

  dispose(): void {
    this.models.dispose();
    this.transit.dispose();
    this.cars.dispose();
    this.under.dispose();
    this.peds.dispose();
    this.companions.dispose();
    this.brushes.dispose();
    this.softTop.batch.dispose();
    this.umbrellas.batch.dispose();
    this.riders.dispose();
    for (const b of this.detailList) b.dispose();
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}

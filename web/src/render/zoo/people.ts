// Draws everybody in the zoo near the camera: visitors (guests.ts) with their prams, keepers (keepers.ts) and those on
// the chairlift (lift.ts). The bodies, clothes and steps are those of all people of the city.
import type * as THREE from 'three';
import { KIND, kindLook, type KindLook } from '../../sim/kinds';
import { ModelBatch } from '../agents/batch';
import { HOLDS_PRAM, pramShape } from '../agents/companions';
import { Gait, WALK_RATE } from '../agents/gait';
import { palette } from '../agents/ped-look';
import { PeopleBatch } from '../agents/people-batch';
import { ACC_BACKPACK, ACC_CAP } from '../agents/person-shape';
import { personOf } from '../agents/wardrobe';
import { JACKETS, LEGS, POSE, SHIRTS } from '../fx/crowd-props';
import { PEOPLE_M, shownAt } from '../fx/crowd-util';
import type { ZooFile } from './data';
import { Guests } from './guests';
import { crowd, dayOf, liftRuns, talksNow, type When } from './hours';
import { Keepers, talkSpot } from './keepers';
import type { ZooNow } from './layer';
import { Lift } from './lift';
import type { Wildlife } from './wildlife';

const CAP = 1300;
const AT_WORK = 5;
const PRAM: KindLook = { length: 1, width: 0.6, height: 1.05, lift: 0, color: 0, sprite: 0 };
const HOODS = palette([0x23272d, 0x3d4f63, 0x6b3038, 0x4c5a45, 0x8a8378]);
/** What the keepers wear (an estimate). */
const GREENS = palette([0x3f5a35, 0x4a6340]);
/** The camera is further away than this: nobody is there to be seen. */
const LIVE_M = 900;
const AWAY_S = 60;

export class ZooPeople {
  readonly guests: Guests;
  readonly keepers: Keepers;
  readonly lift: Lift;
  readonly batch: PeopleBatch;
  private readonly prams: ModelBatch;
  private readonly gait: Gait;
  private readonly look = kindLook(KIND.ped);
  private readonly looks = new Map<number, KindLook>();
  private readonly slots = new Map<number, number>();
  private away = Infinity;
  private day = -1;
  /** Enclosures fed now. */
  fed: ReadonlySet<string> = new Set();
  in = 0;

  constructor(
    private readonly zoo: ZooFile,
    scene: THREE.Scene,
    private readonly wild: Wildlife,
    private readonly ground: (x: number, z: number) => number,
  ) {
    this.guests = new Guests(zoo, 2027);
    this.keepers = new Keepers(
      wild.herds.map((h) => h.herd),
      11,
    );
    this.lift = new Lift(zoo, scene);
    this.batch = new PeopleBatch(CAP, 'zoo-people', this.look);
    this.prams = new ModelBatch(160, 'zoo-prams', pramShape());
    scene.add(...this.batch.meshes, this.prams.mesh);
    this.gait = new Gait(2048);
  }

  update(now: ZooNow, up: number): void {
    const b = this.batch;
    const eye = now.camera.position;
    b.clear();
    this.prams.n = 0;
    const [x0, z0, x1, z1] = [-1575, -3770, -702, -3014];
    const off = Math.hypot(Math.max(x0 - eye.x, 0, eye.x - x1), Math.max(z0 - eye.z, 0, eye.z - z1));
    const when: When = now;
    if (off > LIVE_M || up <= 0) {
      this.away += now.dt;
      b.commit();
      this.prams.commit();
      this.lift.chairs.n = 0;
      this.lift.chairs.commit();
      return;
    }
    const day = dayOf(now.time);
    if (this.away > AWAY_S || Math.abs(day - this.day) > 1) this.guests.forget();
    this.day = day;
    this.away = 0;
    const talks = talksNow(this.zoo, when, now.rain);
    this.fed = new Set(talks.keys());
    const share = crowd(this.zoo, when, now.rain, now.temp);
    const dt = Math.min(now.pace, 0.5);
    if (dt > 0) this.guests.update(dt, share, talks);
    else if (!this.in) this.guests.update(1e-4, share, talks); // (paused from the start: they stand there)
    const work = now.hour >= 7.5 && now.hour < 19 ? 1 : 0;
    this.keepers.update(dt, work, (h) => Math.hypot(h.e.ring[0]! - eye.x, h.e.ring[1]! - eye.z) < 260);
    b.eye.copy(eye);
    b.uTime.value = (b.uTime.value + dt) % 3600;
    const warm = now.temp > 14;
    const tops = warm ? SHIRTS : JACKETS;
    this.in = 0;
    for (const p of this.guests.people()) {
      this.in++;
      const d = Math.hypot(p.x - eye.x, p.z - eye.z);
      const on = p.shown * up * shownAt(d, PEOPLE_M);
      const slot = this.slot(p.id);
      this.gait.at(slot, p.id, p.x, p.z, p.walking, WALK_RATE, p.child ? 0.8 : 1, dt);
      if (on <= 0.01 || b.n >= CAP - 40) continue;
      const y = this.ground(p.x, p.z);
      if (y !== y) continue;
      const mask = personOf(p.id, true) & (p.child ? ~ACC_BACKPACK : ~0);
      b.push(this.sized(p.size), p.x, y, p.z, p.heading, tops, (p.id * 7) % (tops.length / 3), 0, on, mask);
      const own = (p.id % 97) * 0.37;
      const legs = (p.id * 5) % (LEGS.length / 3);
      if (p.doing === 'photo' && !p.walking) b.setPose(POSE.photo, own, 1, LEGS, legs);
      else
        b.setPose(
          1 - this.gait.step[slot]!,
          this.gait.phase[slot]!,
          own,
          LEGS,
          legs,
          p.pram ? HOLDS_PRAM : 0,
        );
      if (p.pram && this.prams.n < 160)
        this.prams.push(PRAM, p.x + 0.78 * Math.cos(p.heading), y, p.z + 0.78 * Math.sin(p.heading), p.heading, HOODS, p.id % 5, 0, on); // prettier-ignore
    }
    for (const k of this.keepers.jobs) this.keeper(k.id, k.x, k.z, k.heading, k.walking, k.doing === 'works' ? AT_WORK : -1, k.shown * up, eye, dt); // prettier-ignore
    for (const [id, u] of talks) {
      const e = this.zoo.enclosures.findIndex((q) => q.id === id);
      const s = e >= 0 ? talkSpot(this.zoo.enclosures[e]!.look) : null;
      if (s)
        this.keeper(
          95001 + e,
          s[0],
          s[1],
          s[2],
          false,
          POSE.hold,
          up * Math.min(1, 40 * u, 40 * (1 - u)),
          eye,
          dt,
        );
    }
    this.lift.update(dt, liftRuns(this.zoo, when), share, eye, this.ground, up, b, warm);
    b.commit();
    this.prams.commit();
  }

  private keeper(
    id: number,
    x: number,
    z: number,
    h: number,
    walking: boolean,
    pose: number,
    on: number,
    eye: THREE.Vector3,
    dt: number,
  ): void {
    // prettier-ignore
    const b = this.batch;
    const y = this.ground(x, z);
    const f = on * shownAt(Math.hypot(x - eye.x, z - eye.z), PEOPLE_M);
    if (y !== y || f <= 0.01) return;
    const slot = this.slot(id);
    this.gait.at(slot, id, x, z, walking, WALK_RATE, 1, dt);
    b.push(this.look, x, y, z, h, GREENS, id % 2, 0, f, (personOf(id) & ~ACC_BACKPACK) | ACC_CAP);
    if (pose >= 0) b.setPose(pose, (id % 97) * 0.37, 1, GREENS, 0);
    else b.setPose(1 - this.gait.step[slot]!, this.gait.phase[slot]!, id % 7, GREENS, 0);
  }

  private slot(id: number): number {
    let s = this.slots.get(id);
    if (s === undefined) {
      s = this.slots.size % 2048;
      this.slots.set(id, s);
    }
    return s;
  }
  private sized(k: number): KindLook {
    let l = this.looks.get(k);
    if (!l) this.looks.set(k, (l = { ...this.look, height: this.look.height * k, width: this.look.width * (0.35 + 0.65 * k), length: this.look.length * (0.35 + 0.65 * k) })); // prettier-ignore
    return l;
  }

  stats(): Record<string, unknown> {
    return { visitors: this.in, drawnPeople: this.batch.n, keepers: this.keepers.jobs.length, fed: [...this.fed], lift: Math.round(this.lift.stats().v * 100) / 100, chairs: this.lift.chairs.n }; // prettier-ignore
  }

  dispose(): void {
    this.batch.dispose();
    this.prams.mesh.removeFromParent();
    this.prams.dispose();
    this.lift.dispose();
  }
}

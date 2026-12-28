// Which sounds there are right now, and where: every one hangs on something that is there (a tram, a crowd, a
// weir, a flock, a fire), with the place of that thing. Nothing sounds without its source. No Web Audio here.
import { Rng } from '../core/rng';
import { KIND } from '../sim/kinds';
import { POSE_MASK, POSE_SHIFT } from '../sim/protocol';
import { Nature } from './emit-nature';
import { Traffic } from './emit-traffic';
import { doppler, lift } from './mix';
import { Found, heightOf, ramp, type Emitter, type Ear, type Shot, type SoundWorld } from './scene';

/** Most voices at once, and of each class (by the beginning of the name). */
export const MAX_VOICES = 24;
const BUSY: readonly [RegExp, number][] = [[/^tram$/, 4], [/^car/, 7], [/^heavy$/, 3], [/^siren/, 2], [/^waterjet$/, 3], [/^squeal$/, 2], [/^brush$/, 2], [/^site$/, 1], [/^(market|beergarden|crowd)$/, 2]]; // prettier-ignore
/** A weir is heard this far (it was heard over half the old town: a surf). */
const WEIR_M = 280;
const MUSIC_M = 700;
/** Softer than this at the ear: not worth a voice. */
export const HUSH = 0.012;
const HUSH_BED = 0.003;

export const heardAt = (
  e: { gain: number; near: number; x: number; y: number; z: number; round?: boolean },
  ear: Ear,
): number =>
  // prettier-ignore
  e.round ? e.gain : (e.gain * e.near) / Math.max(e.near, Math.hypot(e.x - ear.x, e.y - ear.y, e.z - ear.z));

export class Emitters {
  /** The picked ones of this moment, loudest first. */
  readonly out: Emitter[] = [];
  private readonly found = new Found();
  private readonly traffic = new Traffic();
  private readonly nature = new Nature();
  /** The voices of the last look: they give way to a louder one only when it is clearly louder. */
  private kept = new Set<string>();
  private readonly rng = new Rng(77);
  private readonly flown = new Map<string, number>();

  /** What made a single sound since the last look. */
  get shots(): readonly Shot[] {
    return this.found.shots;
  }

  /** Looks round; `dt`: seconds since the last look. */
  look(w: SoundWorld, ear: Ear, dt: number): readonly Emitter[] {
    const f = this.found;
    f.begin(dt);
    this.traffic.look(w, ear, dt, f);
    this.nature.look(w, ear, dt, f);
    this.river(w, ear, dt);
    this.music(w, ear);
    // (a house that burns is heard down the street: user 2026-12-28)
    for (const e of w.fires)
      f.add(
        `fire-${e.id}`,
        'fire',
        e.x,
        w.ground(e.x, e.z) + 6,
        e.z,
        0.17 + 0.3 * Math.sqrt(Math.min(1, e.heat)),
        26,
      );
    // the water roars at the nozzle and drums on the wall it hits
    for (const e of w.jets) {
      const y = w.ground(e.tx, e.tz) + 4;
      f.add(
        `jet-${e.id}`,
        'waterjet',
        0.35 * e.x + 0.65 * e.tx,
        0.35 * e.y + 0.65 * y,
        0.35 * e.z + 0.65 * e.tz,
        0.42 * e.on,
        15,
        0.94 + 0.03 * (e.id % 5),
      );
    }
    for (const e of w.works) f.add(`works-${e.id}`, 'works', e.x, w.ground(e.x, e.z) + 1, e.z, 0.42, 10);
    for (const e of w.sites) f.add(`site-${e.id}`, 'site', e.x, w.ground(e.x, e.z) + 6, e.z, 0.3, 16);
    for (const e of w.air) {
      const d = Math.hypot(e.x - ear.x, e.y - ear.y, e.z - ear.z);
      const was = this.flown.get(e.id);
      this.flown.set(e.id, d);
      // (a jump of the camera is no flight)
      const nearer =
        was === undefined || dt <= 0 || Math.abs(was - d) > (e.sound === 'jet' ? 30 : 8) ? 0 : (was - d) / dt;
      if (e.sound === 'jet') {
        // the fan sings ahead of it, the jets roar behind it: one passes into the other as it flies by
        const ahead = ramp(nearer, -50, 28);
        f.add(
          `air-${e.id}`,
          'jet',
          e.x,
          e.y,
          e.z,
          0.5 * e.power * Math.sqrt(1 - 0.88 * ahead),
          300,
          doppler(nearer),
        );
        f.add(
          `fan-${e.id}`,
          'jetfan',
          e.x,
          e.y,
          e.z,
          0.5 * e.power * (0.45 + 0.55 * ahead),
          300,
          doppler(nearer),
        );
      } else f.add(`air-${e.id}`, 'rotor', e.x, e.y, e.z, 0.7 * e.power, 45, doppler(nearer));
    }
    return this.pick(ear);
  }

  /** Buskers, and the tunes of the fairs. */
  private music(w: SoundWorld, ear: Ear): void {
    const A = w.agents;
    for (let s = 0; s < A.n; s++) {
      const k = A.kind[s]!;
      if (k !== KIND.ped + 12 || !A.id[s] || A.presence[s]! < 0.3) continue;
      if ((A.flags[s]! & POSE_MASK) >> POSE_SHIFT !== 1) continue;
      const [x, y, z] = [A.pos[4 * s]!, heightOf(w, s), A.pos[4 * s + 2]!];
      if (Math.abs(x - ear.x) < MUSIC_M && Math.abs(z - ear.z) < MUSIC_M)
        this.found.add(`busker-${A.id[s]!}`, 'guitar', x, y + 1, z, 0.36, 7);
    }
    for (const f of w.fairs) {
      const y = w.ground(f.x, f.z) + 2;
      if (f.busy <= 0 || Number.isNaN(y)) continue;
      const party = f.kind !== 'xmas' && f.kind !== 'easter' && f.kind !== 'carp' && f.kind !== 'market';
      if (f.kind === 'xmas' || f.kind === 'easter')
        this.found.add(`fair-${f.id}`, f.kind === 'xmas' ? 'jingle' : 'musicbox', f.x, y, f.z, (f.kind === 'xmas' ? 0.09 : 0.065) * f.busy, 10); // prettier-ignore
      else if (party) this.found.add(`fair-${f.id}`, 'stage', f.x, y, f.z, 0.38 * f.busy, 14);
    }
  }

  private river(w: SoundWorld, ear: Ear, dt: number): void {
    const f = this.found;
    let best: { x: number; y: number; z: number; id: string } | null = null;
    let d = WEIR_M;
    for (const p of w.weirs) {
      const e = Math.hypot(p.x - ear.x, p.y - ear.y, p.z - ear.z);
      if (e < d) [best, d] = [p, e];
    }
    if (best)
      f.add(`weir-${best.id}`, 'weir', best.x, best.y, best.z, 0.42 * Math.min(1, (3 * (WEIR_M - d)) / WEIR_M), 12); // prettier-ignore
    const R = w.river;
    let k = -1;
    let n = 160 * 160;
    if (R)
      for (let i = 0; i < R.length; i += 3) {
        const e = (R[i]! - ear.x) ** 2 + (R[i + 1]! - ear.y) ** 2 + (R[i + 2]! - ear.z) ** 2;
        if (e < n) [k, n] = [i, e];
      }
    if (k >= 0) {
      const [x, y, z] = [R![k]!, R![k + 1]!, R![k + 2]!];
      // at the bank the water gurgles; from a bridge or a quay one hears a wide river, a far even rush
      const high = ramp(ear.y - y, 4, 8.5);
      f.add('river', 'river', x, y, z, 0.1 * (1 - high), 9);
      f.add('bigriver', 'bigriver', x, y, z, 0.075 * high, 20);
    }
    for (const b of w.boats) {
      if (b.up < 0.3 || b.f.size[0] < 6 || b.f.model === 'electric' || b.f.model === 'shell') continue;
      const go = Math.min(1, b.v / 2.5);
      f.add(`boat-${b.f.id}-${b.speed}`, b.f.model === 'steamer' ? 'paddle' : 'motor', b.x, b.y + 1, b.z, 0.12 + 0.3 * go, 12, 0.8 + 0.3 * go); // prettier-ignore
      if (b.f.model === 'steamer' && go > 0 && this.rng.next() < dt / 90)
        f.once('steamhorn', b.x, b.y + 6, b.z, 0.6, 25);
    }
  }

  private pick(ear: Ear): readonly Emitter[] {
    const { out } = this;
    const { all } = this.found;
    // (over a tile that is still loading the ground is unknown, and so is the place of a fire there: Web Audio
    // throws at such a number, and one of them mixed up the order of all the others)
    for (const e of all) {
      if (!e.round) e.gain *= lift(e.sound, ear.over);
      const h = heardAt(e, ear);
      e.heard = Number.isFinite(h) ? h : 0;
    }
    // (a siren that has begun does not give way to one just as loud)
    const rank = (e: Emitter): number =>
      e.heard * (!this.kept.has(e.key) ? 1 : e.sound.startsWith('siren') ? 3 : 1.25);
    all.sort((a, b) => rank(b) - rank(a));
    out.length = 0;
    const left = BUSY.map(([, n]) => n);
    for (const e of all) {
      if (out.length >= MAX_VOICES) break;
      if (e.heard < (e.round ? HUSH_BED : this.kept.has(e.key) ? HUSH * 0.8 : HUSH)) continue;
      const c = BUSY.findIndex(([r]) => r.test(e.sound));
      if (c >= 0 && left[c]!-- <= 0) continue;
      out.push(e);
    }
    this.kept = new Set(out.map((e) => e.key));
    out.sort((a, b) => b.heard - a.heard);
    return out;
  }
}

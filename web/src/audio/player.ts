// The Web Audio side: loops that follow their emitters, and single sounds at a place, through the desk of graph.ts.
// Starts only after the user has clicked or pressed a key (browsers insist, and nobody wants a page that makes noise
// by itself). Tests and the listening page give it an offline context.
import { Buffers, type Clip, type Maker } from './buffers';
import { Graph } from './graph';
import { dull, GROUPS, groupOf, type Group } from './mix';
import type { Emitter } from './scene';

const FADE_S = 0.35;
/** A siren that changes its tune does so at once. */
const QUICK_S = 0.05;
/** Most single sounds at once: bells and events may take the last places. */
export const MAX_ONCE = 36;
const MAX_SMALL = 20;
/** A bed all round is played twice, the second half a round later and this much slower: the pair never repeats. */
const TWIN = 0.943;

interface Voice {
  srcs: AudioBufferSourceNode[];
  gain: GainNode;
  /** None for what is all round (rain, wind): a place that trails a moving camera made it fade. */
  pan: PannerNode | null;
  air: BiquadFilterNode | null;
  quick: boolean;
}

/** The worker that makes the sounds without a recording. */
function workerMaker(): { make: Maker; end: () => void } {
  const w = new Worker(new URL('./synth-worker.ts', import.meta.url), { type: 'module' });
  const wait = new Map<string, (a: Float32Array<ArrayBuffer>) => void>();
  w.onmessage = (ev: MessageEvent<{ name: string; a: Float32Array<ArrayBuffer> }>) => {
    wait.get(ev.data.name)?.(ev.data.a);
    wait.delete(ev.data.name);
  };
  return {
    make: (name, hz) =>
      new Promise((ok) => {
        wait.set(name, ok);
        w.postMessage({ name, hz });
      }),
    end: () => w.terminate(),
  };
}

export class Player {
  private ctx: BaseAudioContext | null = null;
  private graph: Graph | null = null;
  private buffers: Buffers | null = null;
  private end: (() => void) | null = null;
  private readonly voices = new Map<string, Voice>();
  private readonly at = { x: 0, y: 0, z: 0 };
  private level = 0.6;
  private snow = 0;
  private once = 0;

  constructor(private readonly given?: { ctx: BaseAudioContext; make: Maker }) {
    if (given) this.open(given.ctx, given.make);
  }

  get running(): boolean {
    return this.ctx !== null && (this.ctx.state === 'running' || !!this.given);
  }
  get voiceCount(): number {
    return this.voices.size + this.once;
  }
  get stats(): { voices: number; once: number; recordings: number; mb: number } {
    return {
      voices: this.voices.size,
      once: this.once,
      ...(this.buffers?.stats ?? { recordings: 0, mb: 0 }),
    };
  }

  private open(ctx: BaseAudioContext, make: Maker): void {
    this.ctx = ctx;
    this.graph = new Graph(ctx);
    this.graph.master.gain.value = this.level;
    this.buffers = new Buffers(ctx, make);
  }

  /** Call from a click or a key press. */
  start(): void {
    if (this.ctx) {
      void (this.ctx as AudioContext).resume?.();
      return;
    }
    let ctx: AudioContext;
    try {
      ctx = new AudioContext();
    } catch {
      return; // no sound device
    }
    const w = workerMaker();
    this.end = w.end;
    this.open(ctx, w.make);
    void ctx.resume();
  }

  /** 0–1; 0 also when muted, paused or hidden. */
  setLevel(v: number): void {
    if (v === this.level) return;
    this.level = v;
    if (this.ctx) this.graph!.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.12);
  }

  /** The levels of the groups, the street's echo, and the snow that dulls (0–1). */
  mix(levels: Readonly<Record<Group, number>>, echo: number, snow: number): void {
    this.snow = snow;
    if (!this.graph) return;
    for (const g of GROUPS) this.graph.set(g, levels[g]);
    this.graph.setEcho(echo);
  }

  listen(x: number, y: number, z: number, fx: number, fy: number, fz: number): void {
    [this.at.x, this.at.y, this.at.z] = [x, y, z];
    const c = this.ctx;
    if (!c) return;
    const L = c.listener;
    if (L.positionX) {
      const t = c.currentTime;
      const to = (p: AudioParam, v: number): void => void p.setTargetAtTime(v, t, 0.05);
      to(L.positionX, x);
      to(L.positionY, y);
      to(L.positionZ, z);
      to(L.forwardX, fx);
      to(L.forwardY, fy);
      to(L.forwardZ, fz);
    } else {
      L.setPosition(x, y, z);
      L.setOrientation(fx, fy, fz, 0, 1, 0);
    }
  }

  private cut(x: number, y: number, z: number): number {
    const a = this.at;
    return Math.min(this.ctx!.sampleRate * 0.45, dull(Math.hypot(x - a.x, y - a.y, z - a.z), this.snow));
  }

  /** gain → air → place → the group's bus. */
  private chain(
    x: number,
    y: number,
    z: number,
    near: number,
    group: Group,
  ): Pick<Voice, 'gain' | 'pan' | 'air'> {
    // prettier-ignore
    const c = this.ctx!;
    const p = c.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = near;
    p.rolloffFactor = 1;
    p.positionX.value = x;
    p.positionY.value = y;
    p.positionZ.value = z;
    const air = c.createBiquadFilter();
    air.type = 'lowpass';
    air.Q.value = -3; // (dB: no bump at the edge)
    air.frequency.value = this.cut(x, y, z);
    const gain = c.createGain();
    gain.connect(air).connect(p).connect(this.graph!.into(group));
    return { gain, pan: p, air };
  }

  private source(clip: Clip, rate: number): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = clip.b;
    src.loop = true;
    src.loopStart = clip.from;
    src.loopEnd = clip.to;
    src.playbackRate.value = rate;
    return src;
  }

  private voice(e: Emitter, key: string, clip: Clip): Voice {
    const c = this.ctx!;
    const t = c.currentTime;
    // everyone starts at another place of the loop
    let h = 0;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
    const s = clip.to - clip.from;
    const begin = ((h % 997) / 997) * s;
    const quick = e.sound.startsWith('siren');
    if (!e.round) {
      const v = this.chain(e.x, e.y, e.z, e.near, groupOf(e.sound));
      v.gain.gain.value = 0;
      const src = this.source(clip, e.rate);
      src.connect(v.gain);
      src.start(t, clip.from + begin);
      return { ...v, srcs: [src], quick };
    }
    const gain = c.createGain();
    gain.gain.value = 0;
    gain.connect(this.graph!.into(groupOf(e.sound)));
    const wide = clip.b.numberOfChannels > 1 ? 0.35 : 0.75;
    const srcs = [1, TWIN].map((r, k) => {
      const src = this.source(clip, e.rate * r);
      const pan = c.createStereoPanner();
      pan.pan.value = k ? wide : -wide;
      const half = c.createGain();
      half.gain.value = Math.SQRT1_2;
      src.connect(half).connect(pan).connect(gain);
      src.start(t, clip.from + ((begin + (k * s) / 2) % s));
      return src;
    });
    return { srcs, gain, pan: null, air: null, quick };
  }

  /** Plays these emitters and lets go of the others. */
  follow(list: readonly Emitter[]): void {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    const keep = new Set<string>();
    for (const e of list) {
      const clip = this.buffers!.get(e.sound);
      if (!clip) continue;
      const key = `${e.key}|${e.sound}`;
      keep.add(key);
      let v = this.voices.get(key);
      if (!v) this.voices.set(key, (v = this.voice(e, key, clip)));
      v.gain.gain.setTargetAtTime(e.gain, t, v.quick ? QUICK_S : e.round ? 2 * FADE_S : FADE_S / 2);
      v.srcs.forEach((s, k) => s.playbackRate.setTargetAtTime(e.rate * (k ? TWIN : 1), t, 0.12));
      if (!v.pan) continue;
      v.pan.positionX.setTargetAtTime(e.x, t, 0.08);
      v.pan.positionY.setTargetAtTime(e.y, t, 0.08);
      v.pan.positionZ.setTargetAtTime(e.z, t, 0.08);
      v.air!.frequency.setTargetAtTime(this.cut(e.x, e.y, e.z), t, 0.2);
    }
    for (const [key, v] of this.voices) {
      if (keep.has(key)) continue;
      const fade = v.quick ? QUICK_S : FADE_S / 2;
      v.gain.gain.setTargetAtTime(0, t, fade);
      // (after nine times that it is 78 dB down: no click)
      for (const s of v.srcs) s.stop(t + 9 * fade);
      v.srcs[0]!.onended = () => (v.pan ?? v.gain).disconnect();
      this.voices.delete(key);
    }
  }

  /** One sound at a place, `after` seconds from now. False while it is still being made. */
  play(
    name: string,
    x: number,
    y: number,
    z: number,
    gain: number,
    near: number,
    after = 0,
    hz?: number,
    rate = 1,
  ): boolean {
    if (!Number.isFinite(x + y + z + gain + rate)) return true; // no known place: let go of it
    const c = this.ctx;
    const clip = c && this.buffers!.get(name, hz);
    if (!c || !clip) return false;
    const group = groupOf(name);
    if (this.once >= (group === 'bells' || group === 'events' ? MAX_ONCE : MAX_SMALL)) return true;
    const v = this.chain(x, y, z, near, group);
    v.gain.gain.value = gain;
    const src = c.createBufferSource();
    src.buffer = clip.b;
    src.playbackRate.value = rate;
    src.connect(v.gain);
    src.start(c.currentTime + Math.max(0, after));
    this.once++;
    src.onended = () => {
      this.once--;
      v.pan!.disconnect();
    };
    return true;
  }

  /** Has it this one already (asks for it if not)? */
  ready(name: string, hz?: number): boolean {
    return !!this.buffers && this.buffers.get(name, hz) !== null;
  }

  missing(name: string): boolean {
    return this.buffers?.missing(name) ?? false;
  }

  dispose(): void {
    this.end?.();
    void (this.ctx as AudioContext | null)?.close?.();
    this.ctx = null;
    this.voices.clear();
  }
}

// The Web Audio side: loops that follow their emitters, and single sounds at a place. Starts only after the
// user has clicked or pressed a key (browsers insist, and nobody wants a page that makes noise by itself).
import type { Emitter } from './emitters';
import { fetchRecording, RECORDINGS } from './recordings';
import { SR } from './synth';

const FADE_S = 0.35;

interface Voice {
  src: AudioBufferSourceNode;
  gain: GainNode;
  /** None for what is all round (rain, wind): a place that trails a moving camera made it fade. */
  pan: PannerNode | null;
}

export class Player {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private worker: Worker | null = null;
  private readonly buffers = new Map<string, AudioBuffer | 'asked'>();
  private readonly voices = new Map<string, Voice>();
  private level = 0.6;
  private once = 0;

  get running(): boolean {
    return this.ctx?.state === 'running';
  }
  get voiceCount(): number {
    return this.voices.size + this.once;
  }

  /** Call from a click or a key press. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
    } catch {
      return; // no sound device
    }
    const squash = this.ctx.createDynamicsCompressor();
    squash.threshold.value = -16;
    squash.ratio.value = 5;
    squash.connect(this.ctx.destination);
    this.master = this.ctx.createGain();
    this.master.gain.value = this.level;
    this.master.connect(squash);
    this.worker = new Worker(new URL('./synth-worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (ev: MessageEvent<{ name: string; a: Float32Array<ArrayBuffer> }>) => {
      const b = this.ctx!.createBuffer(1, ev.data.a.length, SR);
      b.copyToChannel(ev.data.a, 0);
      this.buffers.set(ev.data.name, b);
    };
    void this.ctx.resume();
  }

  /** 0–1; 0 also when muted, paused or hidden. */
  setLevel(v: number): void {
    if (v === this.level) return;
    this.level = v;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.12);
  }

  private buffer(name: string, hz?: number): AudioBuffer | null {
    const b = this.buffers.get(name);
    if (b && b !== 'asked') return b;
    if (!b && this.worker) {
      this.buffers.set(name, 'asked');
      if (hz === undefined && name in RECORDINGS) void this.recorded(name);
      else this.worker.postMessage({ name, hz });
    }
    return null;
  }

  /** The recording of this sound, else the computer-made one. */
  private async recorded(name: string): Promise<void> {
    const b = await fetchRecording(this.ctx!, name);
    if (b) this.buffers.set(name, b);
    else this.worker?.postMessage({ name });
  }

  listen(x: number, y: number, z: number, fx: number, fy: number, fz: number): void {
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

  private panner(x: number, y: number, z: number, near: number): PannerNode {
    const p = this.ctx!.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = near;
    p.rolloffFactor = 1;
    p.positionX.value = x;
    p.positionY.value = y;
    p.positionZ.value = z;
    p.connect(this.master!);
    return p;
  }

  /** Plays these emitters and lets go of the others. */
  follow(list: readonly Emitter[]): void {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    const keep = new Set<string>();
    for (const e of list) {
      const key = `${e.key}|${e.sound}`;
      const b = this.buffer(e.sound);
      if (!b) continue;
      keep.add(key);
      let v = this.voices.get(key);
      if (!v) {
        const pan = e.round ? null : this.panner(e.x, e.y, e.z, e.near);
        const gain = c.createGain();
        gain.gain.value = 0;
        gain.connect(pan ?? this.master!);
        const src = c.createBufferSource();
        src.buffer = b;
        src.loop = true;
        src.connect(gain);
        // everyone starts at another place of the loop
        let h = 0;
        for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
        src.start(t, ((h % 997) / 997) * b.duration);
        v = { src, gain, pan };
        this.voices.set(key, v);
      }
      v.gain.gain.setTargetAtTime(e.gain, t, FADE_S / 2);
      v.src.playbackRate.setTargetAtTime(e.rate, t, 0.2);
      if (!v.pan) continue;
      v.pan.positionX.setTargetAtTime(e.x, t, 0.08);
      v.pan.positionY.setTargetAtTime(e.y, t, 0.08);
      v.pan.positionZ.setTargetAtTime(e.z, t, 0.08);
    }
    for (const [key, v] of this.voices) {
      if (keep.has(key)) continue;
      v.gain.gain.setTargetAtTime(0, t, FADE_S / 2);
      v.src.stop(t + 2 * FADE_S);
      v.src.onended = () => (v.pan ?? v.gain).disconnect();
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
    const b = c && this.buffer(name, hz);
    if (!c || !b) return false;
    const pan = this.panner(x, y, z, near);
    const g = c.createGain();
    g.gain.value = gain;
    g.connect(pan);
    const src = c.createBufferSource();
    src.buffer = b;
    src.playbackRate.value = rate;
    src.connect(g);
    src.start(c.currentTime + after);
    this.once++;
    src.onended = () => {
      this.once--;
      pan.disconnect();
    };
    return true;
  }

  /** Has it made this one already (asks for it if not)? */
  ready(name: string, hz?: number): boolean {
    return this.buffer(name, hz) !== null;
  }

  dispose(): void {
    this.worker?.terminate();
    void this.ctx?.close();
    this.ctx = null;
    this.voices.clear();
  }
}

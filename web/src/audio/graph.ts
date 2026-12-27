// The desk all voices run through: groups with their own level, one shared echo of the street, and at the end a
// limiter and a soft edge, so that nothing clips. Works the same on an offline context (tests and the listening page).
import { GROUPS, type Group } from './mix';

/** The echo of a street: a few hard answers from the fronts, then a tail that dies away in under a second. */
const ECHO_S = 1;
/** The limiter makes up for what it takes off (Web Audio's own rule); this gives that back. */
const TRIM = 0.72;
const EDGE = 0.8;

export class Graph {
  /** What the user hears, 0–1. */
  readonly master: GainNode;
  private readonly group = {} as Record<Group, { in: GainNode; send: GainNode; level: number }>;
  private readonly wet: GainNode;

  constructor(readonly ctx: BaseAudioContext) {
    const c = ctx;
    this.master = c.createGain();
    const limit = c.createDynamicsCompressor();
    limit.threshold.value = -10;
    limit.knee.value = 8;
    limit.ratio.value = 12;
    limit.attack.value = 0.004;
    limit.release.value = 0.28;
    const trim = c.createGain();
    trim.gain.value = TRIM;
    const edge = c.createWaveShaper();
    edge.curve = softEdge();
    this.master.connect(limit).connect(trim).connect(edge).connect(c.destination);
    const echo = c.createConvolver();
    echo.normalize = false;
    echo.buffer = street(c);
    this.wet = c.createGain();
    this.wet.gain.value = 0;
    this.wet.connect(echo).connect(this.master);
    for (const g of GROUPS) {
      const gain = c.createGain();
      const send = c.createGain();
      // (bells bring the air of their tower with them; what is all round has no echo of its own)
      send.gain.value = g === 'ambience' ? 0 : g === 'bells' ? 0.35 : g === 'nature' ? 0.6 : 1;
      gain.connect(this.master);
      gain.connect(send).connect(this.wet);
      this.group[g] = { in: gain, send, level: 1 };
    }
  }

  into(g: Group): AudioNode {
    return this.group[g].in;
  }

  /** Levels of the groups, reached softly within about `s` seconds. */
  set(g: Group, level: number, s = 0.3): void {
    const G = this.group[g];
    if (Math.abs(level - G.level) < 0.002) return;
    G.level = level;
    G.in.gain.setTargetAtTime(level, this.ctx.currentTime, s);
  }

  setEcho(v: number): void {
    this.wet.gain.setTargetAtTime(v, this.ctx.currentTime, 0.8);
  }
}

/** Straight up to EDGE, then rounder and rounder, never over 0.98. */
function softEdge(): Float32Array<ArrayBuffer> {
  const n = 2049;
  const a = new Float32Array(n);
  const room = 0.98 - EDGE;
  for (let i = 0; i < n; i++) {
    const x = (2 * i) / (n - 1) - 1;
    const v = Math.abs(x);
    a[i] = Math.sign(x) * (v < EDGE ? v : EDGE + room * Math.tanh((v - EDGE) / room));
  }
  return a;
}

function street(c: BaseAudioContext): AudioBuffer {
  const sr = c.sampleRate;
  const b = c.createBuffer(2, Math.round(ECHO_S * sr), sr);
  let seed = 4711;
  const rnd = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  };
  for (let ch = 0; ch < 2; ch++) {
    const a = b.getChannelData(ch);
    for (const [ms, g] of ch
      ? [
          [23, 0.5],
          [41, 0.34],
          [71, 0.24],
          [118, 0.13],
        ]
      : [
          [19, 0.46],
          [47, 0.36],
          [66, 0.22],
          [127, 0.14],
        ])
      // prettier-ignore
      for (let i = 0; i < 40; i++) a[Math.round((ms! / 1000) * sr) + i]! += (g! / 6) * Math.exp(-i / 9);
    let low = 0;
    for (let i = Math.round(0.03 * sr); i < a.length; i++) {
      const t = i / sr;
      low += (0.42 - 0.3 * t) * (rnd() - low); // the tail grows duller
      a[i]! += low * 0.05 * Math.exp(-t * 6.9) * Math.min(1, (t - 0.03) * 40);
    }
  }
  return b;
}

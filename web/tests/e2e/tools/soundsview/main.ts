// Renders a place through the real Soundscape on an offline context (tools/sounds.mjs). With --src the
// tool puts an older soundscape in its place, for comparison.
import { Soundscape } from '../../../../src/audio/soundscape';
import { PLACES, Scene } from './places';

const SR = 44_100;
const STEP = Math.ceil((0.1 * SR) / 128) * 128;

interface Heard {
  wav: string;
  voices: number;
  sounds: string[];
}
interface AnyPlayer {
  ready(name: string, hz?: number): boolean;
  voiceCount: number;
  buffers: Map<string, unknown> | { clips: Map<string, unknown>; none: Set<string> };
}

/** The app opens an AudioContext when it is clicked: here it gets the offline one. */
function lend(ctx: OfflineAudioContext): void {
  Object.defineProperty(ctx, 'state', { get: () => 'running' });
  ctx.resume = () => Promise.resolve();
  (window as unknown as { AudioContext: unknown }).AudioContext = function () {
    return ctx;
  };
}

function names(p: AnyPlayer): Map<string, unknown> {
  return p.buffers instanceof Map ? p.buffers : p.buffers.clips;
}
async function settled(p: AnyPlayer): Promise<void> {
  const none = p.buffers instanceof Map ? null : p.buffers.none;
  for (let k = 0; k < 600; k++) {
    if (![...names(p)].some(([n, b]) => b === 'asked' && !none?.has(n))) return;
    await new Promise((ok) => setTimeout(ok, 25));
  }
  throw new Error('sounds do not come');
}

async function run(id: string, warm: string[]): Promise<[AudioBuffer, Heard, string[]]> {
  const P = PLACES.find((p) => p.id === id)!;
  const ctx = new OfflineAudioContext(2, Math.round(P.s * SR), SR);
  lend(ctx);
  const s = new Soundscape();
  const p = s.player as unknown as AnyPlayer & { start(): void };
  p.start();
  for (const n of warm) p.ready(n, n.startsWith('bell') && n !== 'bell' ? Number(n.slice(4)) : undefined);
  await settled(p);
  const scene = new Scene(P);
  const t0 = Date.parse(P.from);
  const dt = STEP / SR;
  let voices = 0;
  const look = (i: number): void => {
    const t = i * dt;
    scene.step(t, dt);
    s.update(dt + 1e-9, t0 + t * 60_000, 1, P.ear(t), [0, 0, -1], P.thunder ?? 0, () => scene.world as never);
    voices = Math.max(voices, p.voiceCount);
  };
  const plan = (i: number): void => {
    if (i * STEP >= ctx.length) return;
    void ctx.suspend((i * STEP) / SR).then(() => {
      look(i);
      plan(i + 1);
      void OfflineAudioContext.prototype.resume.call(ctx);
    });
  };
  look(0);
  plan(1);
  const b = await ctx.startRendering();
  await settled(p);
  const all = [...names(p).keys()];
  return [b, { wav: '', voices, sounds: all }, all];
}

function wav(b: AudioBuffer): string {
  const n = b.length;
  const v = new DataView(new ArrayBuffer(44 + 4 * n));
  const text = (o: number, s: string): void => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  v.setUint32(4, 36 + 4 * n, true);
  text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 2, true);
  v.setUint32(24, SR, true);
  v.setUint32(28, 4 * SR, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 16, true);
  text(36, 'data');
  v.setUint32(40, 4 * n, true);
  const ch = [b.getChannelData(0), b.getChannelData(1)];
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 2; c++)
      v.setInt16(44 + 4 * i + 2 * c, Math.round(32767 * Math.max(-1, Math.min(1, ch[c]![i]!))), true);
  const bytes = new Uint8Array(v.buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}

declare global {
  interface Window {
    places: string[];
    hear(id: string): Promise<Heard>;
  }
}
window.places = PLACES.map((p) => p.id);
window.hear = async (id) => {
  // once to learn which sounds are needed, once with all of them at hand
  const [, , need] = await run(id, []);
  const [b, h] = await run(id, need);
  return { ...h, wav: wav(b) };
};

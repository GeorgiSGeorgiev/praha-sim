// The samples of the sounds: asked for when first needed, a recording from its file, the others from a worker that
// makes them. Recordings are kept at 32 000 samples a second (the files hold no more) and the ones not heard for the
// longest time are let go of when together they take too much memory.
import { fetchRecording, RECORDINGS } from './recordings';
import { SR } from './samples';
import { isMade } from './synth';

export const KEEP_BYTES = 64 * 1024 * 1024;
const FILE_SR = 32_000;

export interface Clip {
  b: AudioBuffer;
  /** Where a loop begins and ends (s). */
  from: number;
  to: number;
}
/** Makes the samples of a sound (`hz`: a bell of that note); the app asks a worker, the tests make them at once. */
export type Maker = (name: string, hz?: number) => Promise<Float32Array<ArrayBuffer>>;

export class Buffers {
  private readonly clips = new Map<string, Clip | 'asked'>();
  private readonly none = new Set<string>();
  /** Bytes and the time of last use of each recording. */
  private readonly held = new Map<string, [bytes: number, used: number]>();
  private bytes = 0;
  private clock = 0;
  private decoder: Pick<BaseAudioContext, 'decodeAudioData'>;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly maker: Maker,
  ) {
    try {
      this.decoder = new OfflineAudioContext(1, 1, FILE_SR);
    } catch {
      this.decoder = ctx;
    }
  }

  /** The clip, or null while it is on its way (it is asked for). */
  get(name: string, hz?: number): Clip | null {
    const c = this.clips.get(name);
    if (c === 'asked') return null;
    if (c) {
      const h = this.held.get(name);
      if (h) h[1] = ++this.clock;
      return c;
    }
    this.clips.set(name, 'asked');
    void this.fetch(name, hz);
    return null;
  }

  /** There is no such sound: its recording did not come, and nothing makes it. */
  missing(name: string): boolean {
    return this.none.has(name);
  }

  private async fetch(name: string, hz?: number): Promise<void> {
    if (hz === undefined && name in RECORDINGS) {
      const b = await fetchRecording(this.decoder, name);
      if (b) {
        const pad = RECORDINGS[name]!.loop ?? 0;
        this.clips.set(name, { b, from: pad, to: pad ? pad + RECORDINGS[name]!.s : b.duration });
        this.keep(name, b.length * b.numberOfChannels * 4);
        return;
      }
      if (!isMade(name)) {
        this.none.add(name); // it stays silent
        return;
      }
    }
    const a = await this.maker(name, hz);
    const b = this.ctx.createBuffer(1, a.length, SR);
    b.copyToChannel(a, 0);
    this.clips.set(name, { b, from: 0, to: b.duration });
  }

  private keep(name: string, bytes: number): void {
    this.held.set(name, [bytes, ++this.clock]);
    this.bytes += bytes;
    while (this.bytes > KEEP_BYTES && this.held.size > 1) {
      let [old, when] = ['', Infinity];
      for (const [n, h] of this.held) if (h[1] < when && n !== name) [old, when] = [n, h[1]];
      this.bytes -= this.held.get(old)![0];
      this.held.delete(old);
      this.clips.delete(old);
    }
  }

  get stats(): { recordings: number; mb: number } {
    return { recordings: this.held.size, mb: Math.round((this.bytes / 1048576) * 10) / 10 };
  }
}

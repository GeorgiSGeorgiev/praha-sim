// Recorded sounds (M9 part 7): files in public/audio that take the place of a computer-made sound. A file is
// fetched when its sound is first needed; if it is missing or cannot be played, the computer-made one sounds.
// Every entry names its author and licence, and stands in ATTRIBUTION.md too (tests/unit/recordings.test.ts).
import list from './recordings.json';
import type { SoundName } from './synth';

export interface Recording {
  /** File name in public/audio. */
  file: string;
  /** Loudness beside the computer-made sound it replaces (1: the same). */
  gain?: number;
  title: string;
  author: string;
  licence: string;
  /** Where it comes from (a page), or "own recording". */
  source: string;
}

export const RECORDINGS = list as Partial<Record<SoundName, Recording>>;
/** All files together (bytes). */
export const AUDIO_BUDGET = 3 * 1024 * 1024;

/** The recording of a sound, ready to play; null when there is none or it fails. */
export async function fetchRecording(
  ctx: Pick<BaseAudioContext, 'decodeAudioData'>,
  name: string,
  recordings: Partial<Record<string, Recording>> = RECORDINGS,
  base: string = import.meta.env.BASE_URL,
): Promise<AudioBuffer | null> {
  const r = recordings[name];
  if (!r) return null;
  try {
    const res = await fetch(`${base}audio/${r.file}`);
    if (!res.ok) throw new Error(`${res.status}`);
    const b = await ctx.decodeAudioData(await res.arrayBuffer());
    const g = r.gain ?? 1;
    if (g !== 1)
      for (let c = 0; c < b.numberOfChannels; c++) {
        const a = b.getChannelData(c);
        for (let i = 0; i < a.length; i++) a[i]! *= g;
      }
    return b;
  } catch (err) {
    console.info(`recording of "${name}" not played, the computer-made sound is used`, err);
    return null;
  }
}

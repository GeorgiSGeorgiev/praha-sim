// Recorded sounds: files in public/audio, some in place of a computer-made sound, some that have no other. A file is
// fetched when its sound is first needed; if it is missing or cannot be played, the computer-made one sounds, or
// nothing. The list is written by pipeline/sounds/cut.py from pipeline/sounds/recordings.yaml: every entry names its
// author, licence and page, and stands in ATTRIBUTION.md too (tests/unit/recordings.test.ts).
import list from './recordings.json';

export interface Recording {
  /** File name in public/audio. */
  file: string;
  /** Length of the sound (s; of a loop, of one round). */
  s: number;
  /** A loop begins this far into the file (s): around it lies more of the same, so its seam is never heard. */
  loop?: number;
  /** Loudness beside what the file holds (1: the same). */
  gain?: number;
  title: string;
  author: string;
  licence: string;
  /** The page it comes from, or "own recording". */
  source: string;
}

export type RecordedName = keyof typeof list;
export const RECORDINGS: Partial<Record<string, Recording>> = list;
/** All files together (bytes). */
export const AUDIO_BUDGET = 6 * 1024 * 1024;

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

// What the music boxes at the fairs play.
import { level, SR } from './samples';
import { lay, mix, noise, note, secs, strike, tune, TAU, type Make } from './synth-kit';

const pin = (hz: number): Float32Array => strike(hz, 1.4, [[1, 1, 0.5], [3, 0.3, 0.15], [5.4, 0.12, 0.06]]); // prettier-ignore
const low = (hz: number): Float32Array => strike(hz, 1.6, [[1, 1, 0.7], [2, 0.25, 0.3]]); // prettier-ignore

/** A tune of our own for Easter: a bright scale over C, F, G, at a dance's pace. */
export const musicbox: Make = (r) => tune(r, 14.4, 0.45, [0, 2, 4, 7, 9, 12, 14, 16], [72, 77, 79, 72], pin, low); // prettier-ignore

/**
 * Christmas: the chorus of "Jingle Bells" (James Lord Pierpont, 1857, long free of rights) in our own setting, with
 * sleigh bells. [note, beats]; G is 67.
 */
const SONG: readonly (readonly [number, number])[] = [
  [76, 1], [76, 1], [76, 2], [76, 1], [76, 1], [76, 2], [76, 1], [79, 1], [72, 1.5], [74, 0.5], [76, 4],
  [77, 1], [77, 1], [77, 1.5], [77, 0.5], [77, 1], [76, 1], [76, 1], [76, 0.5], [76, 0.5], [76, 1], [74, 1], [74, 1], [76, 1], [74, 2], [79, 2],
  [76, 1], [76, 1], [76, 2], [76, 1], [76, 1], [76, 2], [76, 1], [79, 1], [72, 1.5], [74, 0.5], [76, 4],
  [77, 1], [77, 1], [77, 1.5], [77, 0.5], [77, 1], [76, 1], [76, 1], [76, 0.5], [76, 0.5], [79, 1], [79, 1], [77, 1], [74, 1], [72, 4],
]; // prettier-ignore
const CHORDS = [60, 60, 60, 60, 65, 60, 62, 55, 60, 60, 60, 60, 65, 60, 55, 60];

export const jingle: Make = (r) => {
  const beat = 0.31;
  const rest = 6;
  const a = secs((64 + rest) * beat);
  let at = 0;
  for (const [n, beats] of SONG) {
    lay(a, pin(note(n)), at * beat + r.range(0, 0.008), r.range(0.75, 0.9));
    lay(a, pin(note(n + 12)), at * beat + 0.012, 0.16);
    at += beats;
  }
  CHORDS.forEach((c, bar) => {
    lay(a, low(note(c - 12)), 4 * bar * beat, 0.45);
    for (const b of [1, 3]) for (const up of [4, 7]) lay(a, low(note(c + (c === 62 && up === 4 ? 3 : up))), (4 * bar + b) * beat, 0.16); // prettier-ignore
  });
  const bells = secs(a.length / SR);
  for (let b = 0; b < 64; b++) lay(bells, shake(r), b * beat, b % 2 ? 0.55 : 1);
  return mix([level(a), 1], [bells, 0.16]);
};

/** A strap of small round bells, shaken once. */
function shake(r: Parameters<Make>[0]): Float32Array {
  const a = noise(r, 0.16, 5200, 9500, false);
  const tones = [5130, 5890, 6740, 7480].map((hz) => hz * r.range(0.99, 1.01));
  for (let i = 0; i < a.length; i++) {
    const t = i / SR;
    let v = 0.5 * a[i]!;
    for (const hz of tones) v += 0.16 * Math.sin(TAU * hz * t);
    a[i] = v * Math.min(1, t * 400) * Math.exp(-t / 0.035);
  }
  return level(a);
}

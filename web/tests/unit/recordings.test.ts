// Recorded sounds: every file is listed with author and licence, all of them stay small, and without one (or
// with a broken one) the computer-made sound is used.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { knownSound } from '../../src/audio/mix';
import { AUDIO_BUDGET, fetchRecording, RECORDINGS } from '../../src/audio/recordings';
import { captionOf } from '../../src/audio/soundscape';
import type { AnySound } from '../../src/audio/scene';

const DIR = fileURLToPath(new URL('../../public/audio/', import.meta.url));
const NOTES = readFileSync(fileURLToPath(new URL('../../../ATTRIBUTION.md', import.meta.url)), 'utf8');
const FREE = /^(CC0|CC BY( \d|$)|public domain|pixabay content license|own recording)/i;
/** Bells are named in the subtitles after their church. */
const TOWER = /^(stroke|cock$|adalbert|sacredheart|loreta|sirentest)/;

afterEach(() => vi.unstubAllGlobals());

describe('recorded sounds', () => {
  it('are named after a sound, exist, may be used, and are attributed', () => {
    for (const [name, r] of Object.entries(RECORDINGS)) {
      if (!r) throw new Error(name);
      expect(knownSound(name), `${name} has a group in the mix`).toBe(true);
      if (!TOWER.test(name)) expect(captionOf(name as AnySound), `${name} has a subtitle`).not.toBeNull();
      expect(existsSync(DIR + r.file), r.file).toBe(true);
      expect(r.licence, r.file).toMatch(FREE);
      expect(r.source, r.file).toMatch(/^(https:\/\/|own recording)/);
      for (const s of [r.author, r.file, r.licence]) expect(NOTES).toContain(s);
    }
  });

  it('have no file nobody knows of, and stay under 6 MB', () => {
    const files = readdirSync(DIR).filter((f) => f !== 'README.txt');
    expect(files.sort()).toEqual(
      Object.values(RECORDINGS)
        .map((r) => r!.file)
        .sort(),
    );
    expect(files.reduce((n, f) => n + statSync(DIR + f).size, 0)).toBeLessThanOrEqual(AUDIO_BUDGET);
  });

  const one = {
    tram: { file: 'tram.ogg', s: 3, gain: 0.5, title: 't', author: 'a', licence: 'CC0', source: 's' },
  };
  const samples = new Float32Array([0.8, -0.8]);
  const ctx = {
    decodeAudioData: async () =>
      ({ numberOfChannels: 1, getChannelData: () => samples }) as unknown as AudioBuffer,
  };

  it('are fetched and set to their loudness', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => (asked.push(u), new Response(new ArrayBuffer(8))));
    const b = await fetchRecording(ctx, 'tram', one, '/base/');
    expect(asked).toEqual(['/base/audio/tram.ogg']);
    expect(b!.getChannelData(0)[0]).toBeCloseTo(0.4);
  });

  it('give way to the computer-made sound when missing or broken', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    expect(await fetchRecording(ctx, 'car', one, '/')).toBeNull();
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    expect(await fetchRecording(ctx, 'tram', one, '/')).toBeNull();
    vi.stubGlobal('fetch', async () => new Response(new ArrayBuffer(8)));
    const broken = { decodeAudioData: () => Promise.reject(new Error('no')) };
    expect(await fetchRecording(broken, 'tram', one, '/')).toBeNull();
  });
});

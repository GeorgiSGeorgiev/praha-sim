// The subtitles of the soundscape, and what it hands to the player.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { captions, Soundscape, soundSettings } from '../../src/audio/soundscape';
import { nowhere, type SoundWorld } from '../../src/audio/scene';

const none = { n: 0, id: new Uint32Array(0), kind: new Uint8Array(0), flags: new Uint8Array(0), pos: new Float32Array(0), presence: new Float32Array(0) }; // prettier-ignore
const NIGHT = Date.parse('2027-06-08T03:20:00+02:00');

function listen(w: SoundWorld, missing: string[] = [], running = true): string[] {
  const s = new Soundscape();
  vi.spyOn(s.player, 'running', 'get').mockReturnValue(running);
  s.player.missing = (n) => missing.includes(n);
  for (let i = 0; i < 40; i++)
    s.update(0.11, NIGHT, 1, { x: 0, y: 3, z: 0, over: 3 }, [0, 0, -1], 0, () => w);
  return captions.value.map((c) => c.key ?? c.name!.en);
}

describe('subtitles', () => {
  beforeEach(() => {
    vi.stubGlobal('document', { hidden: false });
    soundSettings.value = { ...soundSettings.value, subtitles: true, muted: false };
  });
  const storm = { ...nowhere(none), rain: 12, wind: 14, wet: 1 };
  it('name a sound once, though two loops make it', () => {
    const said = listen(storm);
    expect(said).toContain('sound.rain');
    expect(said).toContain('sound.storm');
    expect(new Set(said).size).toBe(said.length);
  });
  it('do not name a recording that did not come', () => {
    expect(listen(storm, ['storm'])).not.toContain('sound.storm');
  });
  it('tell of the sounds with the sound off too', () => {
    expect(listen(storm, [], false)).toContain('sound.rain');
  });
  it('are empty when they are turned off', () => {
    soundSettings.value = { ...soundSettings.value, subtitles: false };
    expect(listen(storm)).toEqual([]);
  });
});

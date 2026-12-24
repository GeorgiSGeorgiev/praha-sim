import { describe, expect, it } from 'vitest';
import { GameClock, parseHhMm, pragueParts } from '../../src/core/clock';
import { chooseTier } from '../../src/core/tier';
import { formatCam, parseUrlState } from '../../src/core/url-state';
import { desiredLod, distanceToBox } from '../../src/render/tiles/lod';

describe('LOD selection', () => {
  const limits: [number, number] = [1500, 6000];

  it('switches to finer LODs immediately and to coarser ones only past the hysteresis', () => {
    expect(desiredLod(1000, null, limits)).toBe(0);
    expect(desiredLod(3000, null, limits)).toBe(1);
    expect(desiredLod(9000, null, limits)).toBe(2);
    expect(desiredLod(1600, 0, limits)).toBe(0); // within 15 % of 1500: stay
    expect(desiredLod(1800, 0, limits)).toBe(1);
    expect(desiredLod(1400, 1, limits)).toBe(0);
    expect(desiredLod(6500, 1, limits)).toBe(1);
    expect(desiredLod(7000, 1, limits)).toBe(2);
  });

  it('measures distance to a box as 0 inside', () => {
    const b = { minX: 0, minY: 100, minZ: 0, maxX: 1000, maxY: 200, maxZ: 1000 };
    expect(distanceToBox(500, 150, 500, b)).toBe(0);
    expect(distanceToBox(-300, 600, 500, b)).toBe(500);
  });
});

describe('game clock', () => {
  it('runs 60 game seconds per real second at 1× and caps long steps', () => {
    const c = new GameClock(0, 1);
    c.tick(1000);
    expect(c.time).toBe(60_000);
    c.speed = 16;
    c.tick(5000); // capped to one second
    expect(c.time).toBe(60_000 + 16 * 60_000);
    c.speed = 0;
    c.tick(1000);
    expect(c.time).toBe(60_000 + 16 * 60_000);
  });

  it('sets the Prague time of day across CET and CEST', () => {
    const winter = new GameClock(Date.UTC(2026, 0, 15, 9, 0));
    winter.setTimeOfDay(14.5);
    expect(pragueParts(winter.time).hours).toBeCloseTo(14.5, 6);
    expect(new Date(winter.time).getUTCHours()).toBe(13); // CET = UTC+1
    const summer = new GameClock(Date.UTC(2026, 6, 15, 9, 0));
    summer.setTimeOfDay(14.5);
    expect(new Date(summer.time).getUTCHours()).toBe(12); // CEST = UTC+2
  });

  it('parses hh:mm', () => {
    expect(parseHhMm('07:30')).toBe(7.5);
    expect(parseHhMm('24:00')).toBeNull();
    expect(parseHhMm('x')).toBeNull();
  });
});

describe('URL state and tiers', () => {
  it('parses and formats camera bookmarks', () => {
    const s = parseUrlState('?cam=-250,330,330,35,32&t=14:00&lens=population&pause=1&weather=clear');
    expect(s.cam).toEqual({ x: -250, y: 330, z: 330, heading: 35, pitch: 32 });
    expect(s.hours).toBe(14);
    expect(s.lens).toBe('population');
    expect(s.paused).toBe(true);
    expect(parseUrlState('?cam=1,2,3').cam).toBeNull();
    expect(formatCam({ x: 1.234, y: 2, z: -3.25, heading: -10, pitch: 30 })).toBe('1.2,2,-3.3,350,30');
  });

  it('chooses a tier from the URL, then storage, then the device', () => {
    expect(chooseTier('high', 'low', 8, false).name).toBe('high');
    expect(chooseTier(null, 'low', 8, false).name).toBe('low');
    expect(chooseTier(null, null, 8, false).name).toBe('medium');
    expect(chooseTier(null, null, 8, true).name).toBe('low');
    expect(chooseTier(null, null, 16, false).workers).toBe(3);
  });
});

import { capitalizeFirst } from '../../src/ui/text';

describe('capitalizeFirst', () => {
  it('capitalises Czech names for headings and keeps the rest', () => {
    expect(capitalizeFirst('svatý Mikuláš')).toBe('Svatý Mikuláš');
    expect(capitalizeFirst('člun')).toBe('Člun');
    expect(capitalizeFirst('')).toBe('');
  });
});

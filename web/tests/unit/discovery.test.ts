import { describe, expect, it } from 'vitest';
import type { ContentRecord } from '../../src/data/content';
import { discover, isDiscovered, ZOOM_M } from '../../src/data/discovery';
import { found, isFound, markFound, resetFound, resets } from '../../src/data/found';

const cur = (id: string, x: number, z: number, extra: Partial<ContentRecord> = {}): ContentRecord => ({
  id,
  type: 'curiosity',
  name: { cs: id, en: id },
  x,
  z,
  y: 200,
  inArea: true,
  buildings: [],
  district: 'Praha 2',
  summary: null,
  sources: [],
  verified: '2026-12-01',
  confidence: 'high',
  estimate: false,
  image: null,
  osm: null,
  wikidata: null,
  radius: 100,
  ...extra,
});

describe('discovery', () => {
  const vent = cur('vent', 1000, -500);

  it('needs the view centred within the radius and the camera close', () => {
    const near = { target: { x: 1050, z: -500 }, eye: { x: 1050, y: 400, z: -300 } };
    expect(isDiscovered(vent, near)).toBe(true);
    // centred too far off
    expect(isDiscovered(vent, { ...near, target: { x: 1150, z: -500 } })).toBe(false);
    // centred, but seen from high above
    expect(isDiscovered(vent, { ...near, eye: { x: 1000, y: 200 + ZOOM_M + 10, z: -500 } })).toBe(false);
  });

  it('skips found places and places outside the area', () => {
    const view = { target: { x: 1000, z: -500 }, eye: { x: 1000, y: 300, z: -400 } };
    const far = cur('far', 1000, -500, { inArea: false });
    const ids = (f: (r: ContentRecord) => boolean) => discover([vent, far], f, view).map((r) => r.id);
    expect(ids(() => false)).toEqual(['vent']);
    expect(ids((r) => r.id === 'vent')).toEqual([]);
  });

  it('keeps finds per kind, once each, and resets them', () => {
    resetFound('curiosity');
    const before = resets.value;
    expect(markFound('curiosity', 'vent')).toBe(true);
    expect(markFound('curiosity', 'vent')).toBe(false);
    expect(isFound('curiosity', 'vent')).toBe(true);
    expect(isFound('street_art', 'vent')).toBe(false);
    expect(isFound('landmark', 'vent')).toBe(false);
    resetFound('curiosity');
    expect(found.value.curiosity.size).toBe(0);
    expect(resets.value).toBe(before + 1);
  });
});

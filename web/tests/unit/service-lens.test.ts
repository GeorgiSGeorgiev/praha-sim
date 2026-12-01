import { describe, expect, it } from 'vitest';
import { isLensId, LENSES } from '../../src/render/lens';
import { groupOfCategories, groupOfPlace, SERVICE_GROUPS } from '../../src/render/service-lens';

const idx = (key: string) => SERVICE_GROUPS.findIndex((g) => g.key === key) + 1;

describe('services lens', () => {
  it('picks the most essential service among a building’s places', () => {
    expect(groupOfCategories([15, 17])).toBe(0); // cafés and shops: no public service
    expect(groupOfCategories([12, 2])).toBe(idx('education'));
    expect(groupOfCategories([2, 3, 6])).toBe(idx('emergency'));
    expect(groupOfCategories([22])).toBe(idx('utility'));
  });

  it('maps curated places by type and service subtype', () => {
    expect(groupOfPlace('government', 'ministry')).toBe(idx('government'));
    expect(groupOfPlace('utility', 'heat-plant')).toBe(idx('utility'));
    expect(groupOfPlace('service', 'hospital')).toBe(idx('health'));
    expect(groupOfPlace('service', 'fire-station')).toBe(idx('emergency'));
    expect(groupOfPlace('sports', 'stadium')).toBe(0);
  });

  it('is a lens with a legend entry per group plus "none", and a valid URL id', () => {
    expect(isLensId('services')).toBe(true);
    expect(isLensId('bogus')).toBe(false);
    expect(LENSES.services.legend).toHaveLength(SERVICE_GROUPS.length + 1);
  });
});

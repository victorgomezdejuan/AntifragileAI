// crisis-signal-interruption: help resources by region (D6, pending human review).
import { en } from '@/i18n/locales/en';
import { es } from '@/i18n/locales/es';

import { CRISIS_RESOURCE_IDS, FALLBACK_RESOURCES, resourcesForRegion } from '..';

const ids = (region?: string | null) => resourcesForRegion(region).map((resource) => resource.id);

describe('resourcesForRegion', () => {
  it('ES: 024 and 112', () => {
    expect(resourcesForRegion('ES')).toEqual([
      { id: 'es024', phone: '024', displayNumber: '024' },
      { id: 'es112', phone: '112', displayNumber: '112' },
    ]);
  });

  it('US: 988 and 911', () => {
    expect(resourcesForRegion('US').map((r) => [r.id, r.phone])).toEqual([
      ['us988', '988'],
      ['us911', '911'],
    ]);
  });

  it('GB: Samaritans 116 123 and 999', () => {
    expect(resourcesForRegion('GB')).toEqual([
      { id: 'gbSamaritans', phone: '116123', displayNumber: '116 123' },
      { id: 'gb999', phone: '999', displayNumber: '999' },
    ]);
  });

  it('the region is compared ignoring case and spaces', () => {
    expect(ids(' gb ')).toEqual(['gbSamaritans', 'gb999']);
  });

  it.each([null, undefined, '', 'BR', 'MX', 'FR'])('region %p -> fallback (local number without call + Find A Helpline)', (region) => {
    expect(resourcesForRegion(region)).toBe(FALLBACK_RESOURCES);
    expect(FALLBACK_RESOURCES).toEqual([
      { id: 'localEmergency' },
      { id: 'findAHelpline', url: 'https://findahelpline.com' },
    ]);
  });

  it('every `phone` is digits only (for tel:) and every URL is https://', () => {
    const all = ['ES', 'US', 'GB', null].flatMap((region) => resourcesForRegion(region));
    for (const resource of all) {
      if (resource.phone !== undefined) {
        expect(resource.phone).toMatch(/^\d+$/);
        expect(resource.displayNumber?.replace(/\s/g, '')).toBe(resource.phone);
      }
      if (resource.url !== undefined) expect(resource.url).toMatch(/^https:\/\//);
      expect(resource.phone !== undefined || resource.url !== undefined || resource.id === 'localEmergency').toBe(true);
    }
  });

  it('every id has a name and description in ES and EN', () => {
    for (const id of CRISIS_RESOURCE_IDS) {
      for (const catalog of [es, en]) {
        expect(catalog.crisis.resources[id].name.trim()).not.toBe('');
        expect(catalog.crisis.resources[id].description.trim()).not.toBe('');
      }
    }
    const used = new Set(['ES', 'US', 'GB', null].flatMap((region) => ids(region)));
    expect(used).toEqual(new Set(CRISIS_RESOURCE_IDS));
  });
});

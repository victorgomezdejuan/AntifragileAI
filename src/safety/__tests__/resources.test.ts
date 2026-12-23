// crisis-signal-interruption: help resources by region (D6, pending human review).
import { en } from '@/i18n/locales/en';
import { es } from '@/i18n/locales/es';

import { CRISIS_RESOURCE_IDS, FALLBACK_RESOURCES, resourcesForRegion } from '..';

const FIND_A_HELPLINE = { id: 'findAHelpline', url: 'https://findahelpline.com' };
const REGIONS = ['ES', 'US', 'GB', 'MX', 'AR', 'CO', null];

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

  it.each([
    [
      'MX',
      [
        { id: 'mxLineaDeLaVida', phone: '8009112000', displayNumber: '800 911 2000' },
        { id: 'mx911', phone: '911', displayNumber: '911' },
      ],
    ],
    [
      'AR',
      [
        { id: 'arSaludMental', phone: '08009990091', displayNumber: '0800 999 0091' },
        { id: 'ar911', phone: '911', displayNumber: '911' },
      ],
    ],
    [
      'CO',
      [
        { id: 'co192', phone: '192', displayNumber: '192' },
        { id: 'co123', phone: '123', displayNumber: '123' },
      ],
    ],
  ])('%s: helpline, emergency number and the directory, in that order', (region, own) => {
    expect(resourcesForRegion(region)).toEqual([...own, FIND_A_HELPLINE]);
  });

  it('the region is compared ignoring case and spaces', () => {
    expect(ids(' gb ')).toEqual(['gbSamaritans', 'gb999']);
    expect(resourcesForRegion(' mx ')).toBe(resourcesForRegion('MX'));
    expect(ids(' mx ')[0]).toBe('mxLineaDeLaVida');
  });

  it.each([null, undefined, '', 'BR', 'CL', 'FR'])('region %p -> fallback (local number without call + Find A Helpline)', (region) => {
    expect(resourcesForRegion(region)).toBe(FALLBACK_RESOURCES);
    expect(FALLBACK_RESOURCES).toEqual([
      { id: 'localEmergency' },
      { id: 'findAHelpline', url: 'https://findahelpline.com' },
    ]);
  });

  it('every `phone` is digits only (for tel:) and every URL is https://', () => {
    const all = REGIONS.flatMap((region) => resourcesForRegion(region));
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
    const used = new Set(REGIONS.flatMap((region) => ids(region)));
    expect(used).toEqual(new Set(CRISIS_RESOURCE_IDS));
  });

  it('CO: the 192 texts tell the caller to choose option 4', () => {
    expect(es.crisis.resources.co192.name).toContain('opción 4');
    expect(es.crisis.resources.co192.description).toContain('elige la opción 4');
    expect(en.crisis.resources.co192.name).toContain('option 4');
    expect(en.crisis.resources.co192.description).toContain('choose option 4');
  });

  it('AR: the 911 texts say that some provinces use another number', () => {
    expect(es.crisis.resources.ar911.description).toContain('En algunas provincias');
    expect(en.crisis.resources.ar911.description).toContain('Some provinces');
  });

  it('no Spanish crisis text uses "vosotros" forms (it is read outside Spain too)', () => {
    expect(JSON.stringify(es.crisis)).not.toMatch(/estáis|podéis/i);
  });
});

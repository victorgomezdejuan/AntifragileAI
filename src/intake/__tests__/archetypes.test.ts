import { en } from '@/i18n/locales/en';
import { es } from '@/i18n/locales/es';

import { ARCHETYPES, isArchetype } from '..';

describe('archetypes', () => {
  it('are exactly the five decided codes (Q1)', () => {
    expect(ARCHETYPES).toEqual(['career', 'money', 'housing', 'relationships', 'learning']);
  });

  it('isArchetype accepts only those codes', () => {
    ARCHETYPES.forEach((code) => expect(isArchetype(code)).toBe(true));
    [null, undefined, '', 'Career', 'astrology', 1].forEach((value) => expect(isArchetype(value)).toBe(false));
  });

  it('every archetype has a label and a template in ES and EN, and the catalog has no extra archetypes', () => {
    for (const catalog of [es, en]) {
      expect(Object.keys(catalog.intake.archetypes).sort()).toEqual([...ARCHETYPES].sort());
      ARCHETYPES.forEach((code) => {
        expect(catalog.intake.archetypes[code].label.trim()).not.toBe('');
        expect(catalog.intake.archetypes[code].template.trim()).not.toBe('');
      });
    }
  });
});

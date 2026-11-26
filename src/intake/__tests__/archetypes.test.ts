import { en } from '@/i18n/locales/en';
import { es } from '@/i18n/locales/es';

import { ARCHETYPES, isArchetype } from '..';

describe('arquetipos', () => {
  it('son exactamente los cinco códigos decididos (Q1)', () => {
    expect(ARCHETYPES).toEqual(['career', 'money', 'housing', 'relationships', 'learning']);
  });

  it('isArchetype acepta solo esos códigos', () => {
    ARCHETYPES.forEach((code) => expect(isArchetype(code)).toBe(true));
    [null, undefined, '', 'Career', 'astrology', 1].forEach((value) => expect(isArchetype(value)).toBe(false));
  });

  it('cada arquetipo tiene etiqueta y plantilla en ES y EN, y el catálogo no tiene arquetipos de más', () => {
    for (const catalog of [es, en]) {
      expect(Object.keys(catalog.intake.archetypes).sort()).toEqual([...ARCHETYPES].sort());
      ARCHETYPES.forEach((code) => {
        expect(catalog.intake.archetypes[code].label.trim()).not.toBe('');
        expect(catalog.intake.archetypes[code].template.trim()).not.toBe('');
      });
    }
  });
});

/// <reference types="node" />
// Liga el texto del aviso a DISCLAIMER_VERSION: si cambia `disclaimer.*` (ES o EN), este test falla
// hasta que se sube la versión (re-pide la aceptación) o se actualiza la huella (cambio no material).
import { createHash } from 'crypto';

import { en } from '@/i18n/locales/en';
import { es } from '@/i18n/locales/es';

import { DISCLAIMER_VERSION } from '../disclaimerStorage';

// Huella sha256 de JSON.stringify({ es: es.disclaimer, en: en.disclaimer }) por versión.
const FINGERPRINTS: Record<number, string> = {
  1: '3d3bc028f83cbfe4157a321a69aafc901326096d54da9d4fd33777f637f66699',
};

const leaves = (value: unknown): string[] =>
  typeof value === 'string' ? [value] : Object.values(value as Record<string, unknown>).flatMap(leaves);

describe('texto del aviso', () => {
  it('la huella del texto coincide con la fijada para DISCLAIMER_VERSION', () => {
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ es: es.disclaimer, en: en.disclaimer }))
      .digest('hex');
    if (fingerprint !== FINGERPRINTS[DISCLAIMER_VERSION]) {
      throw new Error(
        `El texto disclaimer.* ha cambiado (huella ${fingerprint}): sube DISCLAIMER_VERSION o actualiza la huella si el cambio no es material.`,
      );
    }
  });

  it('ningún texto de onboarding.* ni disclaimer.* muestra porcentajes (sin probabilidades inventadas)', () => {
    const strings = [es, en].flatMap((catalog) => [...leaves(catalog.onboarding), ...leaves(catalog.disclaimer)]);
    expect(strings.length).toBeGreaterThan(0);
    expect(strings.filter((s) => /\d\s*%|%\s*\d/.test(s))).toEqual([]);
  });

  it('cubre los puntos obligatorios en ambos idiomas', () => {
    expect(es.disclaimer.doesNot.body).toMatch(/médico.*legal.*financiero.*inversión/);
    expect(en.disclaimer.doesNot.body).toMatch(/medical.*legal.*financial.*investment/);
    expect(es.disclaimer.data.body).toMatch(/no guarda ni registra/);
    expect(en.disclaimer.data.body).toMatch(/does not store or log/);
  });
});

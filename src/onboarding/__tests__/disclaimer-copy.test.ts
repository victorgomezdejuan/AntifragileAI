/// <reference types="node" />
// Ties the disclaimer text to DISCLAIMER_VERSION: if `disclaimer.*` (ES or EN) changes, this test fails
// until the version is bumped (re-requests acceptance) or the fingerprint is updated (non-material change).
import { createHash } from 'crypto';

import { en } from '@/i18n/locales/en';
import { es } from '@/i18n/locales/es';

import { DISCLAIMER_VERSION } from '../disclaimerStorage';

// sha256 fingerprint of JSON.stringify({ es: es.disclaimer, en: en.disclaimer }) per version.
const FINGERPRINTS: Record<number, string> = {
  1: '3d3bc028f83cbfe4157a321a69aafc901326096d54da9d4fd33777f637f66699',
  2: '5d806512133e951633934e1434bcb95d586d2aeff7a6c49d184b4de490394d5e',
};

const leaves = (value: unknown): string[] =>
  typeof value === 'string' ? [value] : Object.values(value as Record<string, unknown>).flatMap(leaves);

describe('disclaimer text', () => {
  it('the text fingerprint matches the one pinned for DISCLAIMER_VERSION', () => {
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ es: es.disclaimer, en: en.disclaimer }))
      .digest('hex');
    if (fingerprint !== FINGERPRINTS[DISCLAIMER_VERSION]) {
      throw new Error(
        `The disclaimer.* text has changed (fingerprint ${fingerprint}): bump DISCLAIMER_VERSION or update the fingerprint if the change is not material.`,
      );
    }
  });

  it('no onboarding.* or disclaimer.* text shows percentages (no invented probabilities)', () => {
    const strings = [es, en].flatMap((catalog) => [...leaves(catalog.onboarding), ...leaves(catalog.disclaimer)]);
    expect(strings.length).toBeGreaterThan(0);
    expect(strings.filter((s) => /\d\s*%|%\s*\d/.test(s))).toEqual([]);
  });

  it('covers the mandatory points in both languages', () => {
    expect(es.disclaimer.doesNot.body).toMatch(/médico.*legal.*financiero.*inversión/);
    expect(en.disclaimer.doesNot.body).toMatch(/medical.*legal.*financial.*investment/);
    expect(es.disclaimer.data.body).toMatch(/no guarda ni registra/);
    expect(en.disclaimer.data.body).toMatch(/does not store or log/);
    // llm-proxy-deployment, D10: who receives the text and what is not guaranteed.
    expect(es.disclaimer.data.body).toMatch(/DevExpert Inference.*no podemos garantizar.*no incluyas datos personales/);
    expect(en.disclaimer.data.body).toMatch(/DevExpert Inference.*cannot guarantee.*do not include personal data/);
  });
});

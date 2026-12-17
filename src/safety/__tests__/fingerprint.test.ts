// Content fingerprint of the LLM crisis flag (pure; persisted by `src/db`, `persist-llm-crisis-flag`).
import { crisisFingerprint } from '..';

const CONTENT = ['¿Dejo la consultora?', 'Abrir la cafetería', 'No actuar / mantener la situación actual'];

describe('crisisFingerprint', () => {
  it('is stable, changes when editing the text or the Options and does not contain the text', () => {
    const fp = crisisFingerprint(CONTENT);
    expect(crisisFingerprint([...CONTENT])).toBe(fp);
    expect(crisisFingerprint(['¿Dejo la consultora ya?', ...CONTENT.slice(1)])).not.toBe(fp);
    expect(crisisFingerprint([CONTENT[0], 'Abrir la panadería', CONTENT[2]])).not.toBe(fp);
    expect(crisisFingerprint([CONTENT[0], CONTENT[2], CONTENT[1]])).not.toBe(fp);
    expect(crisisFingerprint([...CONTENT, 'Otra Opción'])).not.toBe(fp);
    expect(fp).not.toMatch(/consultora|cafeter/i);
  });

  it('fits the llm_crisis_flag CHECK (1 to 32 characters, base 36)', () => {
    for (const texts of [CONTENT, [''], ['x'.repeat(5000)]]) {
      expect(crisisFingerprint(texts)).toMatch(/^[0-9a-z]{1,32}$/);
    }
  });
});

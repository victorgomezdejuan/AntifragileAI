// crisis-signal-interruption: LLM flag in session memory only (D4).
import { clearLlmCrisisFlags, crisisFingerprint, flagLlmCrisis, isLlmCrisisFlagged } from '..';

afterEach(() => clearLlmCrisisFlags());

const CONTENT = ['¿Dejo la consultora?', 'Abrir la cafetería', 'No actuar / mantener la situación actual'];

describe('llmCrisisFlags', () => {
  it('flags a Dilemma for a fingerprint; another fingerprint or another Dilemma is not flagged', () => {
    const fp = crisisFingerprint(CONTENT);
    flagLlmCrisis(7, fp);
    expect(isLlmCrisisFlagged(7, fp)).toBe(true);
    expect(isLlmCrisisFlagged(8, fp)).toBe(false);
    expect(isLlmCrisisFlagged(7, crisisFingerprint([...CONTENT, 'Otra Opción']))).toBe(false);
  });

  it('the fingerprint is stable, changes when editing the text or the Options and does not contain the text', () => {
    const fp = crisisFingerprint(CONTENT);
    expect(crisisFingerprint([...CONTENT])).toBe(fp);
    expect(crisisFingerprint(['¿Dejo la consultora ya?', ...CONTENT.slice(1)])).not.toBe(fp);
    expect(crisisFingerprint([CONTENT[0], 'Abrir la panadería', CONTENT[2]])).not.toBe(fp);
    expect(crisisFingerprint([CONTENT[0], CONTENT[2], CONTENT[1]])).not.toBe(fp);
    expect(fp).not.toMatch(/consultora|cafeter/i);
  });

  it('clearLlmCrisisFlags clears all flags', () => {
    const fp = crisisFingerprint(CONTENT);
    flagLlmCrisis(1, fp);
    flagLlmCrisis(2, fp);
    clearLlmCrisisFlags();
    expect(isLlmCrisisFlagged(1, fp)).toBe(false);
    expect(isLlmCrisisFlagged(2, fp)).toBe(false);
  });
});

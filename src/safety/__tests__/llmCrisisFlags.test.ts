// crisis-signal-interruption: flag del LLM solo en memoria de sesión (D4).
import { clearLlmCrisisFlags, crisisFingerprint, flagLlmCrisis, isLlmCrisisFlagged } from '..';

afterEach(() => clearLlmCrisisFlags());

const CONTENT = ['¿Dejo la consultora?', 'Abrir la cafetería', 'No actuar / mantener la situación actual'];

describe('llmCrisisFlags', () => {
  it('marca un Dilema para una huella; otra huella u otro Dilema no están marcados', () => {
    const fp = crisisFingerprint(CONTENT);
    flagLlmCrisis(7, fp);
    expect(isLlmCrisisFlagged(7, fp)).toBe(true);
    expect(isLlmCrisisFlagged(8, fp)).toBe(false);
    expect(isLlmCrisisFlagged(7, crisisFingerprint([...CONTENT, 'Otra Opción']))).toBe(false);
  });

  it('la huella es estable, cambia al editar el texto o las Opciones y no contiene el texto', () => {
    const fp = crisisFingerprint(CONTENT);
    expect(crisisFingerprint([...CONTENT])).toBe(fp);
    expect(crisisFingerprint(['¿Dejo la consultora ya?', ...CONTENT.slice(1)])).not.toBe(fp);
    expect(crisisFingerprint([CONTENT[0], 'Abrir la panadería', CONTENT[2]])).not.toBe(fp);
    expect(crisisFingerprint([CONTENT[0], CONTENT[2], CONTENT[1]])).not.toBe(fp);
    expect(fp).not.toMatch(/consultora|cafeter/i);
  });

  it('clearLlmCrisisFlags vacía todos los flags', () => {
    const fp = crisisFingerprint(CONTENT);
    flagLlmCrisis(1, fp);
    flagLlmCrisis(2, fp);
    clearLlmCrisisFlags();
    expect(isLlmCrisisFlagged(1, fp)).toBe(false);
    expect(isLlmCrisisFlagged(2, fp)).toBe(false);
  });
});

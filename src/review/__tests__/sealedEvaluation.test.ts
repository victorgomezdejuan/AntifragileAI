// blind-review-reveal (D5): resumen defensivo de la Evaluación sellada de la Opción elegida. Claves
// exactas, cóncava por duda, Señales firmes antes que por duda (R3 → R6), secciones ausentes de
// Motores antiguos, JSON mal formado u Opción ausente → `null` (nunca lanza). Más la frontera:
// `src/review` no importa en runtime `@/engine` ni `@/intake`.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { evaluate, type HechosExtraidos, type OptionFacts } from '@/engine';

import { summarizeSealedEvaluation } from '../sealedEvaluation';

function option(overrides: Partial<OptionFacts> = {}): OptionFacts {
  return {
    optionId: 1,
    isStatusQuo: false,
    reversibility: 'yes',
    reversalCost: 'low',
    ruinRisk: false,
    ruinDomains: [],
    lMax: { text: '', boundedness: 'bounded', magnitude: 'low' },
    upside: { text: '', shape: 'bounded' },
    affectsOthers: false,
    reliesOnAdviceWithoutSkin: false,
    reliesOnUntestedNovelty: false,
    longStandingAlternativeExists: false,
    addsComplexity: false,
    subtractiveAlternativeExists: false,
    ...overrides,
  };
}

const hechos = (options: OptionFacts[]): HechosExtraidos => ({ options, candidateAssumptions: [], confirmedByUser: true });

/** Opción 7: Ventana firme (irreversible), cóncava por duda (L_max sin declarar), Lindy firme y Via Negativa por duda. */
const CHOSEN = option({
  optionId: 7,
  reversibility: 'no',
  lMax: { text: '', boundedness: null, magnitude: 'low' },
  reliesOnUntestedNovelty: true,
  longStandingAlternativeExists: true,
  addsComplexity: true,
  subtractiveAlternativeExists: null,
});
const OTHER = option({ optionId: 3, isStatusQuo: true });
const SEALED = JSON.parse(JSON.stringify(evaluate(hechos([CHOSEN, OTHER])))) as Record<string, unknown>;

describe('summarizeSealedEvaluation', () => {
  it('resume la Opción elegida con exactamente sus claves: clase, perfil cóncavo por duda, Aviso y Señales firmes primero', () => {
    const summary = summarizeSealedEvaluation(SEALED, 7);
    expect(summary).toEqual({
      optionClass: 'ventana',
      classByDoubt: false,
      profile: 'concave',
      profileByDoubt: true,
      concaveWarning: true,
      warningByDoubt: true,
      signals: [
        { code: 'lindy', byDoubt: false },
        { code: 'via_negativa', byDoubt: true },
      ],
    });
    expect(Object.keys(summary!).sort()).toEqual(
      ['classByDoubt', 'concaveWarning', 'optionClass', 'profile', 'profileByDoubt', 'signals', 'warningByDoubt'].sort(),
    );
    summary!.signals.forEach((signal) => expect(Object.keys(signal).sort()).toEqual(['byDoubt', 'code']));
    // Sin motivos, sin engineVersion, sin cifras.
    expect(JSON.stringify(summary)).not.toMatch(/reason|engine|\d/);
  });

  it('la otra Opción (Canica, convexa o lineal, sin Señales) se resume por su id', () => {
    expect(summarizeSealedEvaluation(SEALED, 3)).toEqual({
      optionClass: 'canica',
      classByDoubt: false,
      profile: 'linear',
      profileByDoubt: false,
      concaveWarning: false,
      warningByDoubt: false,
      signals: [],
    });
  });

  it('dentro de cada grupo respeta R3 → R6', () => {
    const many = option({
      optionId: 9,
      lMax: { text: '', boundedness: 'bounded', magnitude: 'medium' },
      reliesOnUntestedNovelty: true,
      longStandingAlternativeExists: true,
      addsComplexity: true,
      subtractiveAlternativeExists: true,
      affectsOthers: true,
    });
    const summary = summarizeSealedEvaluation(JSON.parse(JSON.stringify(evaluate(hechos([many])))), 9);
    expect(summary?.signals.map((s) => s.code)).toEqual(['barbell', 'via_negativa', 'lindy', 'skin_in_the_game']);
  });

  it('secciones de Señales ausentes (Motor anterior a esas reglas) = sin Señales', () => {
    const { barbell: _b, viaNegativa: _v, lindy: _l, skinInTheGame: _s, ...old } = SEALED;
    expect(summarizeSealedEvaluation(old, 7)).toMatchObject({ optionClass: 'ventana', signals: [] });
  });

  it.each([
    ['null', null],
    ['texto', 'ventana'],
    ['array', []],
    ['fixture canicaDecision (no es una Evaluación)', { classification: 'canica', signals: ['lindy'] }],
    ['sin reversibility', { ...SEALED, reversibility: undefined }],
    ['sin asymmetry', { ...SEALED, asymmetry: undefined }],
    ['clase desconocida', { ...SEALED, reversibility: { options: [{ optionId: 7, class: 'puerta', byDoubt: false }] } }],
    ['perfil desconocido', { ...SEALED, asymmetry: { options: [{ optionId: 7, profile: 'raro', byDoubt: false }], warnings: [] } }],
    ['byDoubt no booleano', { ...SEALED, reversibility: { options: [{ optionId: 7, class: 'ventana', byDoubt: 'no' }] } }],
    ['Señales mal formadas', { ...SEALED, lindy: { signals: 'lindy' } }],
    ['Señal con código cruzado', { ...SEALED, lindy: { signals: [{ code: 'barbell', optionId: 7, byDoubt: false }] } }],
    ['Señal sin byDoubt', { ...SEALED, lindy: { signals: [{ code: 'lindy', optionId: 7 }] } }],
    ['Avisos mal formados', { ...SEALED, asymmetry: { ...(SEALED.asymmetry as object), warnings: 'x' } }],
  ])('%s → null sin lanzar', (_name, sealed) => {
    expect(summarizeSealedEvaluation(sealed, 7)).toBeNull();
  });

  it('Opción elegida ausente en la Evaluación sellada → null', () => {
    expect(summarizeSealedEvaluation(SEALED, 99)).toBeNull();
  });
});

describe('frontera de src/review', () => {
  const root = join(__dirname, '..');
  const productionFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === '__tests__' ? [] : productionFiles(path);
      return /\.tsx?$/.test(entry.name) ? [path] : [];
    });

  it('no importa @/engine ni @/intake en runtime; import type de @/engine solo en sealedEvaluation.ts', () => {
    const files = productionFiles(root);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      const imports = source.match(/^import[^;]*?from\s+'[^']+'/gm) ?? [];
      for (const statement of imports) {
        const target = /from\s+'([^']+)'/.exec(statement)![1];
        if (/^@\/(intake)(\/|$)|\/intake\//.test(target)) throw new Error(`${file}: importa ${target}`);
        if (/^@\/engine(\/|$)|\/engine\//.test(target)) {
          expect(file.endsWith('sealedEvaluation.ts') && /^import type /.test(statement)).toBe(true);
        }
      }
    }
  });
});

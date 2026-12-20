// blind-review-reveal (D5): defensive summary of the sealed Evaluation of the chosen Option. Exact
// keys, concave by doubt, firm Signals before by-doubt ones (R3 → R8), sections missing from old
// Engines, malformed JSON or missing Option → `null` (never throws). Plus the boundary:
// `src/review` does not import `@/engine` or `@/intake` at runtime.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { evaluate, type DilemmaFacts, type OptionFacts } from '@/engine';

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
    upside: { text: '', shape: 'bounded', magnitude: null },
    harmAccelerates: false,
    gainsFromVariability: true,
    affectsOthers: false,
    reliesOnAdviceWithoutSkin: false,
    reliesOnUntestedNovelty: false,
    longStandingAlternativeExists: false,
    addsComplexity: false,
    subtractiveAlternativeExists: false,
    locksIn: false,
    opensOptions: null,
    ...overrides,
  };
}

const dilemmaFacts = (options: OptionFacts[]): DilemmaFacts => ({ options, candidateAssumptions: [], confirmedByUser: true });

/**
 * Option 7: firm Ventana (irreversible), concave by doubt (undeclared L_max), firm Lindy, Via Negativa
 * by doubt and, since 0.10.0, Iatrogenics by doubt (adds complexity; concave by doubt vs a linear status quo).
 */
const CHOSEN = option({
  optionId: 7,
  reversibility: 'no',
  lMax: { text: '', boundedness: null, magnitude: 'low' },
  reliesOnUntestedNovelty: true,
  longStandingAlternativeExists: true,
  addsComplexity: true,
  subtractiveAlternativeExists: null,
});
const OTHER = option({ optionId: 3, isStatusQuo: true, upside: { text: '', shape: 'bounded', magnitude: 'not_much_larger' } });
const SEALED = JSON.parse(JSON.stringify(evaluate(dilemmaFacts([CHOSEN, OTHER])))) as Record<string, unknown>;

describe('summarizeSealedEvaluation', () => {
  it('summarizes the chosen Option with exactly its keys: class, concave profile by doubt, Warning and firm Signals first', () => {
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
        { code: 'iatrogenics', byDoubt: true },
      ],
    });
    expect(Object.keys(summary!).sort()).toEqual(
      ['classByDoubt', 'concaveWarning', 'optionClass', 'profile', 'profileByDoubt', 'signals', 'warningByDoubt'].sort(),
    );
    summary!.signals.forEach((signal) => expect(Object.keys(signal).sort()).toEqual(['byDoubt', 'code']));
    // No reasons, no engineVersion, no numbers.
    expect(JSON.stringify(summary)).not.toMatch(/reason|engine|\d/);
  });

  it('the other Option (Canica, convex or linear, no Signals) is summarized by its id', () => {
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

  // engine-upside-magnitude (D8): a sealed Evaluation from an older Engine is never recomputed; it
  // is summarized from its closed codes only, whatever its version or reasons.
  it('a literal 0.6.0 sealed Evaluation (linear, reasons without magnitudes) still renders as linear', () => {
    const sealed060 = {
      engineVersion: '0.6.0',
      reversibility: {
        engineVersion: '0.6.0',
        class: 'canica',
        byDoubt: false,
        options: [{ optionId: 4, class: 'canica', byDoubt: false, reasons: ['reversible', 'reversal_cost_low', 'no_ruin_risk'] }],
      },
      asymmetry: {
        engineVersion: '0.6.0',
        options: [{ optionId: 4, profile: 'linear', byDoubt: false, reasons: ['no_ruin_risk', 'l_max_bounded', 'upside_bounded'] }],
        warnings: [],
      },
      barbell: {
        engineVersion: '0.6.0',
        options: [{ optionId: 4, signal: false, byDoubt: false, reasons: ['l_max_bounded', 'l_max_magnitude_low'] }],
        signals: [],
      },
      viaNegativa: { engineVersion: '0.6.0', options: [], signals: [] },
      lindy: { engineVersion: '0.6.0', options: [], signals: [] },
      skinInTheGame: { engineVersion: '0.6.0', options: [], signals: [] },
    };
    expect(summarizeSealedEvaluation(sealed060, 4)).toEqual({
      optionClass: 'canica',
      classByDoubt: false,
      profile: 'linear',
      profileByDoubt: false,
      concaveWarning: false,
      warningByDoubt: false,
      signals: [],
    });
  });

  it('a literal 0.7.0 sealed convex Evaluation (U >> L, no fragility-test reasons) still renders as convex', () => {
    // Hand-written as 0.7.0 sealed it: no harm/gains reasons; never recomputed with the current Engine.
    const sealed070 = {
      engineVersion: '0.7.0',
      reversibility: {
        engineVersion: '0.7.0',
        class: 'canica',
        byDoubt: false,
        options: [{ optionId: 5, class: 'canica', byDoubt: false, reasons: ['reversible', 'reversal_cost_low', 'no_ruin_risk'] }],
      },
      asymmetry: {
        engineVersion: '0.7.0',
        options: [
          {
            optionId: 5,
            profile: 'convex',
            byDoubt: false,
            reasons: ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_low', 'upside_bounded', 'upside_much_larger'],
          },
        ],
        warnings: [],
      },
      barbell: {
        engineVersion: '0.7.0',
        options: [{ optionId: 5, signal: false, byDoubt: false, reasons: ['l_max_bounded', 'l_max_magnitude_low'] }],
        signals: [],
      },
      viaNegativa: { engineVersion: '0.7.0', options: [], signals: [] },
      lindy: { engineVersion: '0.7.0', options: [], signals: [] },
      skinInTheGame: { engineVersion: '0.7.0', options: [], signals: [] },
    };
    expect(summarizeSealedEvaluation(sealed070, 5)).toEqual({
      optionClass: 'canica',
      classByDoubt: false,
      profile: 'convex',
      profileByDoubt: false,
      concaveWarning: false,
      warningByDoubt: false,
      signals: [],
    });
  });

  it('a current sealed Evaluation (R2 since 0.8.0): U >> L with gains is convex; accelerating harm is concave with a firm Warning', () => {
    const uGreaterThanL = option({ optionId: 5, upside: { text: '', shape: 'bounded', magnitude: 'much_larger' } });
    const sealed = JSON.parse(JSON.stringify(evaluate(dilemmaFacts([uGreaterThanL])))) as Record<string, unknown>;
    expect(sealed.engineVersion).toBe('0.10.0');
    expect(summarizeSealedEvaluation(sealed, 5)).toMatchObject({ profile: 'convex', profileByDoubt: false, concaveWarning: false });

    const fragile = option({ optionId: 6, harmAccelerates: true });
    const sealedFragile = JSON.parse(JSON.stringify(evaluate(dilemmaFacts([fragile])))) as Record<string, unknown>;
    expect(sealedFragile.engineVersion).toBe('0.10.0');
    expect(summarizeSealedEvaluation(sealedFragile, 6)).toMatchObject({
      profile: 'concave',
      profileByDoubt: false,
      concaveWarning: true,
      warningByDoubt: false,
    });
  });

  // engine-optionality-signal (D9): hand-written as 0.8.0 sealed it, with no `optionality` section;
  // never recomputed with the current Engine.
  it('a literal 0.8.0 sealed Evaluation (no optionality section) renders with no Optionality chip', () => {
    const sealed080 = {
      engineVersion: '0.8.0',
      reversibility: {
        engineVersion: '0.8.0',
        class: 'canica',
        byDoubt: false,
        options: [{ optionId: 5, class: 'canica', byDoubt: false, reasons: ['reversible', 'reversal_cost_low', 'no_ruin_risk'] }],
      },
      asymmetry: {
        engineVersion: '0.8.0',
        options: [{ optionId: 5, profile: 'linear', byDoubt: false, reasons: ['no_ruin_risk', 'l_max_bounded', 'harm_not_accelerating', 'upside_bounded'] }],
        warnings: [],
      },
      barbell: { engineVersion: '0.8.0', options: [], signals: [] },
      viaNegativa: { engineVersion: '0.8.0', options: [], signals: [] },
      lindy: { engineVersion: '0.8.0', options: [], signals: [{ code: 'lindy', optionId: 5, byDoubt: true }] },
      skinInTheGame: { engineVersion: '0.8.0', options: [], signals: [] },
    };
    expect(summarizeSealedEvaluation(sealed080, 5)).toEqual({
      optionClass: 'canica',
      classByDoubt: false,
      profile: 'linear',
      profileByDoubt: false,
      concaveWarning: false,
      warningByDoubt: false,
      signals: [{ code: 'lindy', byDoubt: true }],
    });
  });

  it('a current (0.10.0) sealed Evaluation with the Optionality Signal on the chosen Option yields its chip (firm or by doubt)', () => {
    const locking = option({ optionId: 5, locksIn: true, opensOptions: false });
    const open = option({ optionId: 6, isStatusQuo: true, locksIn: false });
    const sealed = JSON.parse(JSON.stringify(evaluate(dilemmaFacts([locking, open])))) as Record<string, unknown>;
    expect(sealed.engineVersion).toBe('0.10.0');
    expect(summarizeSealedEvaluation(sealed, 5)?.signals).toEqual([{ code: 'optionality', byDoubt: false }]);
    expect(summarizeSealedEvaluation(sealed, 6)?.signals).toEqual([]);

    const unknown = option({ optionId: 5, locksIn: null, opensOptions: null });
    const sealedDoubt = JSON.parse(JSON.stringify(evaluate(dilemmaFacts([unknown, open])))) as Record<string, unknown>;
    expect(summarizeSealedEvaluation(sealedDoubt, 5)?.signals).toEqual([{ code: 'optionality', byDoubt: true }]);
  });

  // engine-iatrogenics-signal (D9): hand-written as 0.9.0 sealed it, with no `iatrogenics` section;
  // never recomputed with the current Engine.
  it('a literal 0.9.0 sealed Evaluation (no iatrogenics section) renders with no Iatrogenics chip', () => {
    const sealed090 = {
      engineVersion: '0.9.0',
      reversibility: {
        engineVersion: '0.9.0',
        class: 'ventana',
        byDoubt: false,
        options: [{ optionId: 5, class: 'ventana', byDoubt: false, reasons: ['irreversible'] }],
      },
      asymmetry: {
        engineVersion: '0.9.0',
        options: [{ optionId: 5, profile: 'concave', byDoubt: false, reasons: ['l_max_unbounded'] }],
        warnings: [{ code: 'concave_profile', optionId: 5, byDoubt: false }],
      },
      barbell: { engineVersion: '0.9.0', options: [], signals: [] },
      viaNegativa: { engineVersion: '0.9.0', options: [], signals: [{ code: 'via_negativa', optionId: 5, byDoubt: false }] },
      lindy: { engineVersion: '0.9.0', options: [], signals: [] },
      skinInTheGame: { engineVersion: '0.9.0', options: [], signals: [] },
      optionality: { engineVersion: '0.9.0', options: [], signals: [{ code: 'optionality', optionId: 5, byDoubt: true }] },
    };
    expect(summarizeSealedEvaluation(sealed090, 5)).toEqual({
      optionClass: 'ventana',
      classByDoubt: false,
      profile: 'concave',
      profileByDoubt: false,
      concaveWarning: true,
      warningByDoubt: false,
      signals: [
        { code: 'via_negativa', byDoubt: false },
        { code: 'optionality', byDoubt: true },
      ],
    });
  });

  it('a 0.10.0 sealed Evaluation with the Iatrogenics Signal on the chosen Option yields its chip (firm or by doubt)', () => {
    const intervention = option({ optionId: 5, addsComplexity: true, lMax: { text: '', boundedness: 'unbounded', magnitude: null } });
    const statusQuo = option({ optionId: 6, isStatusQuo: true, upside: { text: '', shape: 'bounded', magnitude: 'not_much_larger' } });
    const sealed = JSON.parse(JSON.stringify(evaluate(dilemmaFacts([intervention, statusQuo])))) as Record<string, unknown>;
    expect(sealed.engineVersion).toBe('0.10.0');
    expect(summarizeSealedEvaluation(sealed, 5)?.signals).toEqual([
      { code: 'iatrogenics', byDoubt: false },
    ]);
    expect(summarizeSealedEvaluation(sealed, 6)?.signals).toEqual([]);

    const unknown = { ...intervention, addsComplexity: null };
    const sealedDoubt = JSON.parse(JSON.stringify(evaluate(dilemmaFacts([unknown, statusQuo])))) as Record<string, unknown>;
    expect(summarizeSealedEvaluation(sealedDoubt, 5)?.signals).toEqual([
      { code: 'iatrogenics', byDoubt: true },
    ]);
  });

  it('within each group it keeps R3 → R8', () => {
    const many = option({
      optionId: 9,
      lMax: { text: '', boundedness: 'bounded', magnitude: 'medium' },
      reliesOnUntestedNovelty: true,
      longStandingAlternativeExists: true,
      addsComplexity: true,
      subtractiveAlternativeExists: true,
      affectsOthers: true,
    });
    // Convex status quo (U >> L with gains): the linear `many` that adds complexity gets the firm Iatrogenics Signal.
    const open = option({
      optionId: 2,
      isStatusQuo: true,
      locksIn: false,
      upside: { text: '', shape: 'bounded', magnitude: 'much_larger' },
    });
    const summary = summarizeSealedEvaluation(JSON.parse(JSON.stringify(evaluate(dilemmaFacts([many, open])))), 9);
    expect(summary?.signals.map((s) => s.code)).toEqual(['barbell', 'via_negativa', 'lindy', 'skin_in_the_game', 'iatrogenics']);
    const manyLocking = { ...many, locksIn: true, opensOptions: false };
    const withR7 = summarizeSealedEvaluation(JSON.parse(JSON.stringify(evaluate(dilemmaFacts([manyLocking, open])))), 9);
    expect(withR7?.signals.map((s) => s.code)).toEqual([
      'barbell',
      'via_negativa',
      'lindy',
      'skin_in_the_game',
      'optionality',
      'iatrogenics',
    ]);
  });

  it('missing Signal sections (Engine older than those rules) = no Signals', () => {
    const { barbell: _b, viaNegativa: _v, lindy: _l, skinInTheGame: _s, optionality: _o, iatrogenics: _i, ...old } = SEALED;
    expect(summarizeSealedEvaluation(old, 7)).toMatchObject({ optionClass: 'ventana', signals: [] });
  });

  it.each([
    ['null', null],
    ['text', 'ventana'],
    ['array', []],
    ['fixture canicaDecision (not an Evaluation)', { classification: 'canica', signals: ['lindy'] }],
    ['no reversibility', { ...SEALED, reversibility: undefined }],
    ['no asymmetry', { ...SEALED, asymmetry: undefined }],
    ['unknown class', { ...SEALED, reversibility: { options: [{ optionId: 7, class: 'door', byDoubt: false }] } }],
    ['unknown profile', { ...SEALED, asymmetry: { options: [{ optionId: 7, profile: 'odd', byDoubt: false }], warnings: [] } }],
    ['non-boolean byDoubt', { ...SEALED, reversibility: { options: [{ optionId: 7, class: 'ventana', byDoubt: 'no' }] } }],
    ['malformed Signals', { ...SEALED, lindy: { signals: 'lindy' } }],
    ['Signal with a crossed code', { ...SEALED, lindy: { signals: [{ code: 'barbell', optionId: 7, byDoubt: false }] } }],
    ['Signal without byDoubt', { ...SEALED, lindy: { signals: [{ code: 'lindy', optionId: 7 }] } }],
    ['malformed Warnings', { ...SEALED, asymmetry: { ...(SEALED.asymmetry as object), warnings: 'x' } }],
  ])('%s → null without throwing', (_name, sealed) => {
    expect(summarizeSealedEvaluation(sealed, 7)).toBeNull();
  });

  it('chosen Option missing from the sealed Evaluation → null', () => {
    expect(summarizeSealedEvaluation(SEALED, 99)).toBeNull();
  });
});

describe('src/review boundary', () => {
  const root = join(__dirname, '..');
  const productionFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === '__tests__' ? [] : productionFiles(path);
      return /\.tsx?$/.test(entry.name) ? [path] : [];
    });

  it('does not import @/engine or @/intake at runtime; import type from @/engine only in sealedEvaluation.ts', () => {
    const files = productionFiles(root);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      const imports = source.match(/^import[^;]*?from\s+'[^']+'/gm) ?? [];
      for (const statement of imports) {
        const target = /from\s+'([^']+)'/.exec(statement)![1];
        if (/^@\/(intake)(\/|$)|\/intake\//.test(target)) throw new Error(`${file}: imports ${target}`);
        if (/^@\/engine(\/|$)|\/engine\//.test(target)) {
          expect(file.endsWith('sealedEvaluation.ts') && /^import type /.test(statement)).toBe(true);
        }
      }
    }
  });
});

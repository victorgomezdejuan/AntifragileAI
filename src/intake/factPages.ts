/**
 * Steps of the Facts form for one Option (`guided-dilemma-flow`). Pure: which questions share a
 * screen and in what order. Presentation only: which ones apply is still `applicableFields`.
 */
import { applicableFields, missingAnswers, type FactField, type OptionFactsAnswers } from './facts';

export const FACT_PAGES = [
  { key: 'wayBack', fields: ['reversibility', 'reversalCost'] },
  { key: 'ruin', fields: ['ruinRisk'] },
  { key: 'loss', fields: ['lMaxBoundedness', 'lMaxMagnitude'] },
  { key: 'gain', fields: ['upsideShape'] },
  // They depend on the two previous steps (loss and gain), so they come after them.
  { key: 'surprises', fields: ['harmAccelerates', 'upsideMagnitude', 'gainsFromVariability'] },
  { key: 'burden', fields: ['addsComplexity', 'subtractiveAlternativeExists'] },
  { key: 'freedom', fields: ['locksIn', 'opensOptions'] },
  { key: 'trackRecord', fields: ['reliesOnUntestedNovelty', 'longStandingAlternativeExists'] },
  { key: 'people', fields: ['affectsOthers', 'reliesOnAdviceWithoutSkin'] },
] as const satisfies readonly { key: string; fields: readonly FactField[] }[];

export type FactPageKey = (typeof FACT_PAGES)[number]['key'];

export interface FactPage {
  readonly key: FactPageKey;
  readonly fields: readonly FactField[];
}

/** Steps with at least one question that applies to these answers. */
export function applicablePages(answers: OptionFactsAnswers): FactPage[] {
  const applicable = applicableFields(answers);
  return FACT_PAGES.map(({ key, fields }): FactPage => ({ key, fields: fields.filter((f) => applicable.includes(f)) })).filter(
    ({ fields }) => fields.length > 0,
  );
}

/** First step with an unanswered question, or `null`. */
export function firstPendingPage(answers: OptionFactsAnswers): FactPageKey | null {
  const missing = missingAnswers(answers);
  return applicablePages(answers).find(({ fields }) => fields.some((field) => missing.includes(field)))?.key ?? null;
}


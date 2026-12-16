/**
 * LLM extraction -> Facts form answers (`OptionFactsAnswers`). Pure.
 *
 * A `null` fact from the LLM ("the text does not say") maps to an **unanswered** question
 * (`undefined`), never to "I don't know" (`'unknown'`): doubt is chosen consciously by the user,
 * and the prefill cannot turn the text's silence into by-doubt Signals. Conditional questions that
 * do not apply are removed. The mapping neither confirms nor writes to the database.
 */
import { applicableFields, FACT_FIELDS, type OptionFactsAnswers } from '@/intake/facts';

import type { ExtractedFacts } from './extraction/contract';

export function toOptionFactsAnswers(extracted: ExtractedFacts): OptionFactsAnswers {
  const answers: OptionFactsAnswers = {
    ruinDomains: extracted.ruinRisk === true ? [...extracted.ruinDomains] : [],
    lMaxText: extracted.lMaxText,
    upsideText: extracted.upsideText,
  };
  const writable = answers as unknown as Record<string, unknown>;
  for (const field of FACT_FIELDS) {
    const value = extracted[field];
    if (value !== null) writable[field] = value;
  }
  const applicable = applicableFields(answers);
  for (const field of FACT_FIELDS) {
    if (!applicable.includes(field)) delete writable[field];
  }
  return answers;
}
